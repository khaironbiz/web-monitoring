const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

admin.initializeApp();

const telegramToken = defineSecret("TELEGRAM_BOT_TOKEN");
const REQUEST_TIMEOUT_MS = 10_000;
const TIMEZONE = "Asia/Jakarta";

/**
 * Format timestamp (ms) ke tanggal YYYY-MM-DD berdasarkan zona waktu WIB (Asia/Jakarta).
 * @param {number} timestampMs
 * @returns {string}
 */
function formatDateWIB(timestampMs) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date(timestampMs));
}

/**
 * Format timestamp (ms) ke string tanggal & jam yang mudah dibaca (WIB).
 * @param {number} timestampMs
 * @returns {string}
 */
function formatDateTimeWIB(timestampMs) {
  const formatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${formatter.format(new Date(timestampMs))} WIB`;
}

/**
 * Escape karakter khusus HTML untuk pesan Telegram (parse_mode: HTML).
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Melakukan HTTP GET ke URL target dengan timeout 10 detik.
 * @param {string} url
 * @returns {Promise<{isUp: boolean, httpCode: number|null, responseTimeMs: number, error: string|null}>}
 */
async function probeUrl(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const startTime = Date.now();

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Firebase-Uptime-Monitor/1.0",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });

    const responseTimeMs = Date.now() - startTime;
    const isUp = response.ok;

    return {
      isUp,
      httpCode: response.status,
      responseTimeMs,
      error: isUp ? null : `HTTP ${response.status} ${response.statusText || ""}`.trim(),
    };
  } catch (err) {
    const responseTimeMs = Date.now() - startTime;
    const isTimeout = err && err.name === "AbortError";
    const errorMessage = isTimeout
      ? `Timeout setelah ${REQUEST_TIMEOUT_MS / 1000} detik`
      : err?.cause?.message || err?.message || "Gagal terhubung ke server";

    return {
      isUp: false,
      httpCode: null,
      responseTimeMs,
      error: errorMessage,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Mengirim pesan ke satu Telegram Chat ID via Telegram Bot API.
 * @param {string} token
 * @param {string} chatId
 * @param {string} text
 */
async function sendTelegramMessage(token, chatId, text) {
  if (!token || !chatId) return;

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    logger.warn(`Gagal kirim Telegram ke chatId=${chatId}: HTTP ${response.status} ${body}`);
  }
}

/**
 * Scheduled Function: Mengecek semua website aktif setiap 10 menit,
 * menyimpan current_status + logs harian, dan mengirim notifikasi Telegram
 * hanya saat terjadi perubahan status (UP -> DOWN atau DOWN -> UP).
 */
exports.checkWebsites = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: TIMEZONE,
    region: "asia-southeast1",
    secrets: [telegramToken],
    timeoutSeconds: 120,
    memory: "256MiB",
  },
  async () => {
    const db = admin.database();
    const checkedAt = Date.now();
    const dateKey = formatDateWIB(checkedAt);

    // 1. Ambil data websites, owners, dan current_status secara paralel
    const [websitesSnap, ownersSnap, currentStatusSnap] = await Promise.all([
      db.ref("websites").once("value"),
      db.ref("owners").once("value"),
      db.ref("current_status").once("value"),
    ]);

    const websitesMap = websitesSnap.val() || {};
    const ownersMap = ownersSnap.val() || {};
    const prevStatusMap = currentStatusSnap.val() || {};

    // 2. Filter hanya website yang aktif
    const activeEntries = Object.entries(websitesMap).filter(
      ([, site]) => site && site.active === true && typeof site.url === "string" && site.url.trim() !== ""
    );

    if (activeEntries.length === 0) {
      logger.info("Tidak ada website aktif untuk dicek.");
      return;
    }

    // 3. Lakukan HTTP GET secara paralel
    const checkPromises = activeEntries.map(async ([webId, site]) => {
      const result = await probeUrl(site.url.trim());
      return { webId, site, result };
    });

    const settledResults = await Promise.allSettled(checkPromises);

    const updates = {};
    const notifications = [];
    const botToken = telegramToken.value();
    const defaultGroupChatId = (process.env.DEFAULT_GROUP_CHAT_ID || "").trim();

    for (const settled of settledResults) {
      if (settled.status !== "fulfilled") {
        logger.error("Unexpected error saat pengecekan website:", settled.reason);
        continue;
      }

      const { webId, site, result } = settled.value;
      const { isUp, httpCode, responseTimeMs, error } = result;

      // 4. Siapkan batch update untuk current_status dan logs harian
      updates[`current_status/${webId}`] = {
        isUp,
        httpCode,
        responseTimeMs,
        lastChecked: checkedAt,
        error,
      };

      updates[`logs/${webId}/${dateKey}/${checkedAt}`] = {
        isUp,
        httpCode,
        responseTimeMs,
        error,
      };

      // 5. Evaluasi perubahan status (Anti-Spam / State-Change)
      const prevStatus = prevStatusMap[webId];
      const wasUp = prevStatus && typeof prevStatus.isUp === "boolean" ? prevStatus.isUp : true;

      if (wasUp === isUp) {
        // UP -> UP atau DOWN -> DOWN: tidak kirim notifikasi
        continue;
      }

      const owner = site.ownerId ? ownersMap[site.ownerId] : null;
      const ownerName = owner?.name || "Tidak terdaftar";
      const recipients = new Set();

      if (defaultGroupChatId) {
        recipients.add(defaultGroupChatId);
      }
      if (owner?.telegramChatId && String(owner.telegramChatId).trim() !== "") {
        recipients.add(String(owner.telegramChatId).trim());
      }

      if (recipients.size === 0 || !botToken) {
        continue;
      }

      const waktuWib = formatDateTimeWIB(checkedAt);
      let message = "";

      if (wasUp && !isUp) {
        // UP -> DOWN
        const reason = error || (httpCode ? `HTTP ${httpCode}` : "Tidak dapat dijangkau");
        message = [
          "🔴 <b>WEBSITE DOWN</b>",
          "",
          `<b>Layanan:</b> ${escapeHtml(site.name)}`,
          `<b>URL:</b> ${escapeHtml(site.url)}`,
          `<b>Pemilik:</b> ${escapeHtml(ownerName)}`,
          `<b>Detail Error:</b> ${escapeHtml(reason)}`,
          `<b>Waktu:</b> ${escapeHtml(waktuWib)}`,
        ].join("\n");
      } else if (!wasUp && isUp) {
        // DOWN -> UP
        message = [
          "🟢 <b>WEBSITE RECOVERED</b>",
          "",
          `<b>Layanan:</b> ${escapeHtml(site.name)}`,
          `<b>URL:</b> ${escapeHtml(site.url)}`,
          `<b>Pemilik:</b> ${escapeHtml(ownerName)}`,
          `<b>HTTP Code:</b> ${httpCode ?? 200}`,
          `<b>Response Time:</b> ${responseTimeMs} ms`,
          `<b>Waktu:</b> ${escapeHtml(waktuWib)}`,
        ].join("\n");
      }

      for (const chatId of recipients) {
        notifications.push(sendTelegramMessage(botToken, chatId, message));
      }
    }

    // 6. Simpan seluruh update ke RTDB dalam 1 operasi atomik
    if (Object.keys(updates).length > 0) {
      await db.ref().update(updates);
    }

    // 7. Kirim semua notifikasi Telegram secara paralel
    if (notifications.length > 0) {
      await Promise.allSettled(notifications);
    }

    logger.info(
      `Pengecekan selesai: ${activeEntries.length} website aktif diperiksa, ${notifications.length} notifikasi dikirim.`
    );
  }
);

/**
 * Callable Function (opsional untuk tombol "Test URL" di Dashboard/Websites):
 * Mengecek 1 URL secara langsung dari server agar bebas kendala CORS browser.
 */
exports.testWebsiteUrl = onCall(
  {
    region: "asia-southeast1",
    timeoutSeconds: 20,
    memory: "128MiB",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autentikasi admin diperlukan untuk menguji URL.");
    }

    const url = typeof request.data?.url === "string" ? request.data.url.trim() : "";
    if (!/^https?:\/\/.+/i.test(url)) {
      throw new HttpsError("invalid-argument", "URL tidak valid. Harus diawali http:// atau https://");
    }

    const result = await probeUrl(url);
    return {
      ...result,
      checkedAt: Date.now(),
    };
  }
);

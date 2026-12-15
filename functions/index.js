const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");

admin.initializeApp();

const telegramToken = defineSecret("TELEGRAM_BOT_TOKEN");
const smtpPass = defineSecret("SMTP_PASS");
const REQUEST_TIMEOUT_MS = 10_000;
const TIMEZONE = "Asia/Jakarta";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
 * Mem-parse daftar email (dipisahkan koma/titik koma) dan memfilter alamat yang valid.
 * @param {string} raw
 * @returns {string[]}
 */
function parseEmailList(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(/[,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => EMAIL_REGEX.test(item));
}

/**
 * Membuat transporter Nodemailer dari konfigurasi SMTP environment & secret.
 * Mengembalikan null jika SMTP belum dikonfigurasi.
 * @param {string} pass
 */
function createMailTransporter(pass) {
  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const trimmedPass = (pass || "").trim();

  if (!host || !user || !trimmedPass) {
    return null;
  }

  const parsedPort = Number.parseInt(process.env.SMTP_PORT || "465", 10);
  const port = Number.isFinite(parsedPort) ? parsedPort : 465;

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass: trimmedPass,
    },
  });
}

/**
 * Menyusun subject, plain-text, dan HTML email untuk alert DOWN / RECOVERED.
 */
function buildAlertEmail({ isDown, site, ownerName, reason, httpCode, responseTimeMs, waktuWib }) {
  const statusLabel = isDown ? "WEBSITE DOWN" : "WEBSITE RECOVERED";
  const badgeColor = isDown ? "#dc2626" : "#059669";
  const badgeBg = isDown ? "#fef2f2" : "#ecfdf5";
  const subject = isDown
    ? `[DOWN] ${site.name} — Website Tidak Dapat Dijangkau`
    : `[RECOVERED] ${site.name} — Website Kembali Normal`;

  const detailRows = isDown
    ? [
        ["Layanan", site.name],
        ["URL", site.url],
        ["Pemilik (PIC)", ownerName],
        ["Detail Error", reason],
        ["Waktu", waktuWib],
      ]
    : [
        ["Layanan", site.name],
        ["URL", site.url],
        ["Pemilik (PIC)", ownerName],
        ["HTTP Code", String(httpCode ?? 200)],
        ["Response Time", `${responseTimeMs} ms`],
        ["Waktu", waktuWib],
      ];

  const text = [
    statusLabel,
    "",
    ...detailRows.map(([label, value]) => `${label}: ${value}`),
    "",
    "— PulseWatch Uptime Monitoring",
  ].join("\n");

  const tableRowsHtml = detailRows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:13px;width:140px;vertical-align:top;">${escapeHtml(label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join("");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="background:${badgeBg};border-bottom:1px solid #e2e8f0;padding:18px 20px;">
          <span style="display:inline-block;background:${badgeColor};color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.5px;padding:4px 10px;border-radius:999px;">${statusLabel}</span>
          <h2 style="margin:10px 0 0;font-size:18px;color:#0f172a;">${escapeHtml(site.name)}</h2>
        </div>
        <div style="padding:16px 20px;">
          <table style="width:100%;border-collapse:collapse;">
            ${tableRowsHtml}
          </table>
          <p style="margin:18px 0 0;font-size:11px;color:#94a3b8;">
            Email ini dikirim otomatis sebagai backup notifikasi oleh sistem monitoring PulseWatch.
          </p>
        </div>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

/**
 * Mengirim 1 email notifikasi via Nodemailer SMTP.
 */
async function sendEmailNotification(transporter, { from, to, subject, text, html }) {
  try {
    await transporter.sendMail({ from, to, subject, text, html });
  } catch (err) {
    logger.warn(`Gagal kirim Email ke ${to}: ${err?.message || err}`);
  }
}

/**
 * Scheduled Function: Mengecek semua website aktif setiap 10 menit,
 * menyimpan current_status + logs harian, dan mengirim notifikasi Telegram + backup Email
 * hanya saat terjadi perubahan status (UP -> DOWN atau DOWN -> UP).
 */
exports.checkWebsites = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: TIMEZONE,
    region: "asia-southeast1",
    secrets: [telegramToken, smtpPass],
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
    const telegramNotifications = [];
    const emailNotifications = [];
    const botToken = telegramToken.value();
    const defaultGroupChatId = (process.env.DEFAULT_GROUP_CHAT_ID || "").trim();

    const mailTransporter = createMailTransporter(smtpPass.value());
    const smtpFrom =
      (process.env.SMTP_FROM || "").trim() ||
      (process.env.SMTP_USER || "").trim();
    const defaultAlertEmails = parseEmailList(process.env.DEFAULT_ALERT_EMAIL || "");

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
      const waktuWib = formatDateTimeWIB(checkedAt);
      const isDown = wasUp && !isUp;
      const reason = error || (httpCode ? `HTTP ${httpCode}` : "Tidak dapat dijangkau");

      // 5a. Notifikasi Telegram
      const telegramRecipients = new Set();
      if (defaultGroupChatId) {
        telegramRecipients.add(defaultGroupChatId);
      }
      if (owner?.telegramChatId && String(owner.telegramChatId).trim() !== "") {
        telegramRecipients.add(String(owner.telegramChatId).trim());
      }

      if (telegramRecipients.size > 0 && botToken) {
        let message = "";

        if (isDown) {
          // UP -> DOWN
          message = [
            "🔴 <b>WEBSITE DOWN</b>",
            "",
            `<b>Layanan:</b> ${escapeHtml(site.name)}`,
            `<b>URL:</b> ${escapeHtml(site.url)}`,
            `<b>Pemilik:</b> ${escapeHtml(ownerName)}`,
            `<b>Detail Error:</b> ${escapeHtml(reason)}`,
            `<b>Waktu:</b> ${escapeHtml(waktuWib)}`,
          ].join("\n");
        } else {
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

        for (const chatId of telegramRecipients) {
          telegramNotifications.push(sendTelegramMessage(botToken, chatId, message));
        }
      }

      // 5b. Backup Notifikasi Email (SMTP)
      const emailRecipients = new Set(defaultAlertEmails);
      if (owner?.email) {
        for (const addr of parseEmailList(String(owner.email))) {
          emailRecipients.add(addr);
        }
      }

      if (mailTransporter && smtpFrom && emailRecipients.size > 0) {
        const emailPayload = buildAlertEmail({
          isDown,
          site,
          ownerName,
          reason,
          httpCode,
          responseTimeMs,
          waktuWib,
        });

        emailNotifications.push(
          sendEmailNotification(mailTransporter, {
            from: smtpFrom,
            to: Array.from(emailRecipients).join(", "),
            ...emailPayload,
          })
        );
      }
    }

    // 6. Simpan seluruh update ke RTDB dalam 1 operasi atomik
    if (Object.keys(updates).length > 0) {
      await db.ref().update(updates);
    }

    // 7. Kirim semua notifikasi Telegram & Email secara paralel
    const allNotifications = [...telegramNotifications, ...emailNotifications];
    if (allNotifications.length > 0) {
      await Promise.allSettled(allNotifications);
    }

    logger.info(
      `Pengecekan selesai: ${activeEntries.length} website aktif diperiksa, ` +
        `${telegramNotifications.length} notifikasi Telegram & ${emailNotifications.length} notifikasi Email dikirim.`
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

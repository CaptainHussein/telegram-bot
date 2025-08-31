
const { Telegraf, Markup, session } = require("telegraf");
const fs = require("fs");
const mcJava = require("minecraft-protocol");
const mcBedrock = require("bedrock-protocol");

// ====== إعداد التوكن ======
const BOT_TOKEN = process.env.BOT_TOKEN || "7638511217:AAEVvHO-kU3ii37K2miLQoW5rhD86XVA-Oc";
const bot = new Telegraf(BOT_TOKEN);
bot.use(session());

// ====== التخزين ======
const serversFile = "servers.json";
let servers = fs.existsSync(serversFile) ? JSON.parse(fs.readFileSync(serversFile)) : {};
function saveServers() {
  fs.writeFileSync(serversFile, JSON.stringify(servers, null, 2));
}

// clients النشطة (لكل مستخدم/سيرفر)
const activeClients = {}; // key = `${userId}_${host}_${port}`

// ====== أدوات مساعدة ======
function ensureUser(userId) {
  if (!servers[userId]) servers[userId] = [];
}

function serverKey(userId, host, port) {
  return `${userId}_${host}_${port}`;
}

function findServer(userId, host, port) {
  ensureUser(userId);
  return servers[userId].find((s) => s.host === host && s.port == port);
}

function listJavaVersions() {
  return ["1.21.1", "1.20.4", "1.19.4", "1.19.2", "1.18.2", "1.17.1"];
}
function listBedrockVersions() {
  return ["1.21.80", "1.21.93", "1.21.100", "1.21.110", "1.21.94"];
}

// ====== تشغيل/إيقاف كلاير ======
function startClaire(userId, server) {
  const key = serverKey(userId, server.host, server.port);
  if (activeClients[key]) return; // شغّال أصلاً

  if (server.type === "java") {
    const client = mcJava.createClient({
      host: server.host,
      port: server.port,
      username: "Claire_24_BOT",
      version: server.version,
    });

    activeClients[key] = client;

    client.on("error", (e) => {
      console.log("Java client error:", e?.message);
    });

    client.on("end", () => {
      console.log(`Java client ended ${server.host}:${server.port}`);
      delete activeClients[key];
      if (server.running) {
        setTimeout(() => startClaire(userId, server), 5000);
      }
    });
  } else if (server.type === "bedrock") {
    const client = mcBedrock.createClient({
      host: server.host,
      port: server.port,
      username: "Claire_24_BOT",
      version: server.version,
    });

    activeClients[key] = client;

    client.on("error", (e) => {
      console.log("Bedrock client error:", e?.message);
    });

    // بعض الإصدارات تستخدم 'disconnect' أو 'close'
    const closeHandler = () => {
      console.log(`Bedrock client closed ${server.host}:${server.port}`);
      delete activeClients[key];
      if (server.running) {
        setTimeout(() => startClaire(userId, server), 5000);
      }
    };
    client.on("disconnect", closeHandler);
    client.on("close", closeHandler);
  }
}

function stopClaire(userId, host, port) {
  const key = serverKey(userId, host, port);
  const c = activeClients[key];
  if (c) {
    // محاولات إنهاء لجميع البروتوكولات
    try { c.end?.(); } catch {}
    try { c.disconnect?.(); } catch {}
    try { c.close?.(); } catch {}
    delete activeClients[key];
  }
}

// ====== اختبار اتصال ======
async function pingJava(host, port, version) {
  // يعيد ريزولت لو نجح وإلا يرمي خطأ
  return mcJava.ping({ host, port: parseInt(port), version });
}

function pingBedrock(host, port, version, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let client;
    try {
      client = mcBedrock.createClient({
        host,
        port: parseInt(port),
        username: "PingTest",
        version,
      });

      const ok = () => {
        if (settled) return;
        settled = true;
        try { client.close?.(); } catch {}
        resolve(true);
      };
      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { client.close?.(); } catch {}
        reject(err || new Error("Bedrock ping failed"));
      };

      client.on("start_game", ok);     // نجاح الدخول
      client.on("spawn", ok);
      client.on("join", ok);

      client.on("disconnect", fail);
      client.on("error", fail);
      client.on("close", fail);

      setTimeout(() => fail(new Error("Bedrock ping timeout")), timeoutMs);
    } catch (e) {
      reject(e);
    }
  });
}

// ====== واجهة البوت ======

// /start
bot.start((ctx) => {
  ctx.session.waitingServer = false;
  return ctx.replyWithPhoto(
    { url: "https://l.top4top.io/p_35253qjsd9.jpg" },
    {
      caption:
        "🎉 أهلاً بك في **بوت كلاير** ✨\n" +
        "📌 أدِر سيرفراتك وخليها شغّالة 24/7 🚀",
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([
        [Markup.button.callback("➕ إضافة سيرفر", "add_server")],
        [Markup.button.callback("🖥️ سيرفراتي", "my_servers")],
        [Markup.button.callback("☎️ الدعم", "support")],
      ]),
    }
  );
});

// إضافة سيرفر
bot.action("add_server", (ctx) => {
  ctx.session.waitingServer = true;
  return ctx.reply("✏️ أرسل الآن الـ IP والـ PORT بهذا الشكل:\n`play.example.com:19132`", {
    parse_mode: "Markdown",
  });
});

// استقبال IP:PORT
bot.on("text", (ctx) => {
  if (!ctx.session?.waitingServer) return;
  const input = (ctx.message.text || "").trim();
  if (!input.includes(":")) {
    return ctx.reply("❌ صيغة غير صحيحة! المثال: `play.example.com:19132`", { parse_mode: "Markdown" });
  }

  const [host, portStr] = input.split(":");
  const port = parseInt(portStr);
  if (!host || Number.isNaN(port)) {
    return ctx.reply("❌ تحقق من الـ IP والـ PORT.", { parse_mode: "Markdown" });
  }

  const userId = ctx.from.id;
  ensureUser(userId);

  // إنشاء سجل السيرفر
  const srv = { host, port, type: null, version: null, running: false };
  servers[userId].push(srv);
  saveServers();

  ctx.session.waitingServer = false;

  // صورة + اختيار النوع
  ctx.replyWithPhoto(
    { url: "https://l.top4top.io/p_35253qjsd9.jpg" },
    {
      caption:
        `✅ تم حفظ السيرفر:\n🌍 ${host}:${port}\n\n` +
        `اختر نوع السيرفر:`,
      ...Markup.inlineKeyboard([
        [Markup.button.callback("💻 Java", `set_type_java_${host}_${port}`)],
        [Markup.button.callback("📱 Bedrock", `set_type_bedrock_${host}_${port}`)],
      ]),
    }
  );
});

// تعيين النوع
bot.action(/set_type_(java|bedrock)_(.+)_(\d+)/, (ctx) => {
  const [, type, host, port] = ctx.match;
  const userId = ctx.from.id;
  const server = findServer(userId, host, port);
  if (!server) return ctx.reply("⚠️ السيرفر غير موجود.");
  server.type = type;
  saveServers();

  const versions = type === "java" ? listJavaVersions() : listBedrockVersions();

  return ctx.reply(
    `📌 اختر إصدار ${type.toUpperCase()} لسيرفر:\n🌍 ${host}:${port}`,
    Markup.inlineKeyboard(
      versions.map((v) => [Markup.button.callback(v, `set_version_${host}_${port}_${v}`)])
    )
  );
});

// تعيين الإصدار + اختبار اتصال
bot.action(/set_version_(.+)_(\d+)_(.+)/, async (ctx) => {
  const [, host, port, version] = ctx.match;
  const userId = ctx.from.id;
  const server = findServer(userId, host, port);
  if (!server) return ctx.reply("⚠️ السيرفر غير موجود.");
  if (!server.type) return ctx.reply("⚠️ اختر النوع أولاً (Java / Bedrock).");

  server.version = version;
  saveServers();

  const typeName = server.type.toUpperCase();
  await ctx.reply(`⏳ جاري الاتصال بسيرفر ${typeName}...\nالعنوان: ${host}:${port} | الإصدار: ${version}`);

  if (server.type === "java") {
    try {
      const ping = await pingJava(host, port, version);
      await ctx.reply(`✅ السيرفر Java يعمل!\n👥 اللاعبين: ${ping.players?.online ?? "?"}/${ping.players?.max ?? "?"}`);
    } catch (e) {
      await ctx.reply("❌ فشل الاتصال بسيرفر Java. تأكد من IP/PORT والإصدار.");
    }
  } else {
    try {
      await pingBedrock(host, port, version);
      await ctx.reply("✅ السيرفر Bedrock يعمل!");
    } catch (e) {
      await ctx.reply("❌ فشل الاتصال بسيرفر Bedrock. تأكد من IP/PORT والإصدار.");
    }
  }

  return ctx.reply(
    `✅ تم حفظ الإصدار ${version}.\n` +
    `يمكنك الآن تشغيل **كلاير** من قائمة السيرفرات:`,
    Markup.inlineKeyboard([[Markup.button.callback("🖥️ فتح سيرفراتي", "my_servers")]])
  );
});

// الدعم
bot.action("support", (ctx) => ctx.reply("☎️ راسل الدعم: @YourSupportUser"));

// سيرفراتي (مع الأزرار)
bot.action("my_servers", (ctx) => {
  const userId = ctx.from.id;
  ensureUser(userId);
  if (servers[userId].length === 0) return ctx.reply("⚠️ لا يوجد سيرفرات.");

  servers[userId].forEach((s) => {
    const status = s.running ? "✅ شغال" : "⏹️ متوقف";
    ctx.reply(
      `🌍 ${s.host}:${s.port}\n📌 النوع: ${s.type ?? "؟"}\n📌 الإصدار: ${s.version ?? "؟"}\n📌 الحالة: ${status}`,
      Markup.inlineKeyboard([
        [
          s.running
            ? Markup.button.callback("⏹️ إيقاف كلاير", `stop_${s.host}_${s.port}`)
            : Markup.button.callback("▶️ تشغيل كلاير", `start_${s.host}_${s.port}`)
        ],
        [Markup.button.callback("❌ حذف السيرفر", `delete_${s.host}_${s.port}`)],
      ])
    );
  });
});

// تشغيل كلاير
bot.action(/start_(.+)_(\d+)/, (ctx) => {
  const [, host, port] = ctx.match;
  const userId = ctx.from.id;
  const server = findServer(userId, host, port);
  if (!server) return ctx.reply("⚠️ السيرفر غير موجود.");
  if (!server.type || !server.version) return ctx.reply("⚠️ اختر النوع والإصدار أولاً.");

  server.running = true;
  saveServers();
  startClaire(userId, server);
  return ctx.reply(`🚀 تم تشغيل كلاير على: 🌍 ${host}:${port}`);
});

// إيقاف كلاير
bot.action(/stop_(.+)_(\d+)/, (ctx) => {
  const [, host, port] = ctx.match;
  const userId = ctx.from.id;
  const server = findServer(userId, host, port);
  if (!server) return ctx.reply("⚠️ السيرفر غير موجود.");

  server.running = false;
  saveServers();
  stopClaire(userId, host, port);
  return ctx.reply(`⏹️ تم إيقاف كلاير عن: 🌍 ${host}:${port}`);
});

// حذف سيرفر
bot.action(/delete_(.+)_(\d+)/, (ctx) => {
  const [, host, port] = ctx.match;
  const userId = ctx.from.id;
  ensureUser(userId);

  // أوقفه أولاً لو شغّال
  stopClaire(userId, host, port);

  servers[userId] = servers[userId].filter((s) => !(s.host === host && s.port == port));
  saveServers();
  return ctx.reply(`✅ تم حذف السيرفر: 🌍 ${host}:${port}`);
});

// ====== إعادة تشغيل الكلايرز النشطة عند تشغيل البوت ======
Object.keys(servers).forEach((uid) => {
  servers[uid].forEach((s) => {
    if (s.running && s.type && s.version) {
      startClaire(uid, s);
    }
  });
});

// ====== تشغيل البوت ======
bot.launch().then(() => {
  console.log("🤖 Bot started.");
});
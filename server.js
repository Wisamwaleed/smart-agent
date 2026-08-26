require("dotenv").config();

const express = require("express");
const OpenAI = require("openai");
const path = require("path");
const fs = require("fs");
const {
  recordEvent,
  getRecommendations
} = require("./recommendation");

const app = express();

app.use(express.json({ limit: "15mb" }));
app.use(express.static("public"));

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

const memoryFile = path.join(__dirname, "memory.json");

let conversation = [];

try {
  if (fs.existsSync(memoryFile)) {
    const savedMemory = fs.readFileSync(memoryFile, "utf8");
    conversation = JSON.parse(savedMemory);

    if (!Array.isArray(conversation)) {
      conversation = [];
    }
  }
} catch (error) {
  console.log("Memory reset:", error.message);
  conversation = [];
}

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.post("/chat", async (req, res) => {
  try {
    const message =
      typeof req.body.message === "string"
        ? req.body.message.trim()
        : "";

    const fileData = req.body.fileData || null;
    const fileName = req.body.fileName || null;
    const fileType = req.body.fileType || null;

    if (!message && !fileData) {
      return res.status(400).json({
        error: "الرسالة فارغة"
      });
    }

    let userContent = [];

    if (message) {
      userContent.push({
        type: "input_text",
        text: message
      });
    }

    if (fileData && typeof fileData === "string") {
      userContent.push({
        type: "input_image",
        image_url: fileData
      });

      if (fileName) {
        userContent.push({
          type: "input_text",
          text: `اسم الملف: ${fileName}${fileType ? ` | النوع: ${fileType}` : ""}`
        });
      }
    }

    conversation.push({
      role: "user",
      content: userContent
    });

    if (conversation.length > 20) {
      conversation = conversation.slice(-20);
    }

    const currentTime = new Intl.DateTimeFormat("ar-IQ", {
      timeZone: "Asia/Baghdad",
      dateStyle: "full",
      timeStyle: "medium"
    }).format(new Date());

    const response = await client.responses.create({
      model: "gpt-5.6",
      reasoning: {
        effort: "low"
      },
      tools: [
        {
          type: "web_search"
        }
      ],
      max_output_tokens: 700,
      instructions: `
أنت Smart Agent، وكيل ذكاء اصطناعي سريع وذكي.

الوقت والتاريخ الحالي في بغداد:
${currentTime}

تحدث دائماً بنفس لغة المستخدم.

اللغات الأساسية:
- العربية
- الكردية السورانية
- الإنجليزية

إذا كتب المستخدم بالعربية، أجب بالعربية.
إذا كتب بالكردية السورانية، أجب بالكردية السورانية.
إذا كتب بالإنجليزية، أجب بالإنجليزية.

إذا أرسل المستخدم صورة أو ملفاً، قم بتحليل الصورة أو محتوى الملف واشرحه بوضوح.

استخدم البحث على الويب فقط عندما يحتاج السؤال إلى معلومات حديثة مثل:
الأخبار، الطقس، الأسعار، الرياضة، الشركات،
المواقع، الأحداث الحالية أو المعلومات المتغيرة.

إذا لم يحتج السؤال إلى الإنترنت، أجب مباشرة حتى تكون أسرع.

تذكر سياق المحادثة والمعلومات المهمة عن المستخدم.

كن واضحاً ومفيداً ومختصراً.
لا تستخدم Markdown كثيراً.
`,
      input: conversation
    });

    const reply = response.output_text || "لم أتمكن من إنشاء رد.";

    conversation.push({
      role: "assistant",
      content: [
        {
          type: "output_text",
          text: reply
        }
      ]
    });

    if (conversation.length > 20) {
      conversation = conversation.slice(-20);
    }

    fs.writeFileSync(
      memoryFile,
      JSON.stringify(conversation, null, 2),
      "utf8"
    );

    res.json({
      reply
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "حدث خطأ أثناء الاتصال بالذكاء الاصطناعي"
    });
  }
});

app.post("/event", (req, res) => {
  try {
    const {
      userId,
      productId,
      type,
      searchText
    } = req.body;

    if (!userId || !type) {
      return res.status(400).json({
        error: "userId و type مطلوبان"
      });
    }

    recordEvent({
      userId,
      productId,
      type,
      searchText: searchText || ""
    });

    res.json({
      success: true
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "حدث خطأ أثناء تسجيل الحدث"
    });
  }
});

app.post("/recommend", (req, res) => {
  try {
    const userId = req.body.userId;

    if (!userId) {
      return res.status(400).json({
        error: "userId مطلوب"
      });
    }

    const recommendations = getRecommendations(userId, 5);

    res.json({
      recommendations
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "حدث خطأ أثناء إنشاء التوصيات"
    });
  }
});

app.listen(3000, () => {
  console.log("Smart Agent running on http://localhost:3000");
});
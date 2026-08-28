require("dotenv").config();

const createGoogleClient =
  require("./gemini-client");

const PROVIDER_STATE =
  new Map();

let googleClient = null;


// ========================================
// أدوات عامة
// ========================================

function getGoogleClient() {
  if (!googleClient) {
    googleClient =
      createGoogleClient();
  }

  return googleClient;
}

function getStatus(error) {
  return Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status ||
    0
  );
}

function cooldownTime(status) {
  if (status === 402) {
    // لا يوجد رصيد
    return 30 * 60 * 1000;
  }

  if (status === 429) {
    // Rate limit
    return 60 * 1000;
  }

  if (status === 413) {
    // الطلب أكبر من حد المحرك
    return 5 * 60 * 1000;
  }

  if (
    status === 401 ||
    status === 403 ||
    status === 404
  ) {
    return 10 * 60 * 1000;
  }

  if (
    status >= 500 &&
    status <= 599
  ) {
    return 30 * 1000;
  }

  return 20 * 1000;
}

function markFailure(
  provider,
  status,
  message
) {
  PROVIDER_STATE.set(
    provider,
    {
      until:
        Date.now() +
        cooldownTime(status),

      status,

      message:
        String(message || "")
          .slice(0, 300)
    }
  );
}

function markSuccess(provider) {
  PROVIDER_STATE.delete(
    provider
  );
}

function isCooling(provider) {
  const state =
    PROVIDER_STATE.get(
      provider
    );

  if (!state) {
    return false;
  }

  if (
    Date.now() >=
    state.until
  ) {
    PROVIDER_STATE.delete(
      provider
    );

    return false;
  }

  return true;
}


// ========================================
// تحليل الطلب
// ========================================

function containsImage(request) {
  const input =
    request?.input;

  if (!Array.isArray(input)) {
    return false;
  }

  for (const message of input) {
    const content =
      message?.content;

    if (!Array.isArray(content)) {
      continue;
    }

    if (
      content.some(
        part =>
          part?.type ===
          "input_image"
      )
    ) {
      return true;
    }
  }

  return false;
}

function wantsJson(request) {
  return (
    /JSON صالح فقط|أرجع JSON|JSON فقط/i
      .test(
        String(
          request?.instructions ||
          ""
        )
      )
  );
}

function estimateRequestChars(request) {
  let total =
    String(
      request?.instructions ||
      ""
    ).length;

  const input =
    request?.input;

  if (
    typeof input === "string"
  ) {
    return (
      total +
      input.length
    );
  }

  for (
    const item of
      Array.isArray(input)
        ? input
        : []
  ) {

    if (
      typeof item?.content ===
      "string"
    ) {
      total +=
        item.content.length;

      continue;
    }

    for (
      const part of
        Array.isArray(
          item?.content
        )
          ? item.content
          : []
    ) {

      if (
        part?.type ===
          "input_text" ||
        part?.type ===
          "output_text"
      ) {
        total +=
          String(
            part.text ||
            ""
          ).length;
      }
    }
  }

  return total;
}

function isLargeRequest(request) {
  return (
    estimateRequestChars(
      request
    ) > 18000 ||

    String(
      request
        ?.reasoning
        ?.effort ||
      ""
    ) === "high" ||

    Number(
      request
        ?.max_output_tokens ||
      0
    ) > 4000
  );
}

function toMessages(request) {
  const messages = [];

  if (request.instructions) {
    messages.push({
      role: "system",

      content:
        String(
          request.instructions
        )
    });
  }

  const input =
    request.input;

  if (
    typeof input === "string"
  ) {
    messages.push({
      role: "user",
      content: input
    });

    return messages;
  }

  for (
    const item of
      Array.isArray(input)
        ? input
        : []
  ) {
    let role =
      item.role;

    if (
      role !== "assistant" &&
      role !== "system" &&
      role !== "developer"
    ) {
      role = "user";
    }

    if (role === "developer") {
      role = "system";
    }

    if (
      typeof item.content ===
      "string"
    ) {
      messages.push({
        role,
        content:
          item.content
      });

      continue;
    }

    const texts = [];

    for (
      const part of
        Array.isArray(
          item.content
        )
          ? item.content
          : []
    ) {
      if (
        part?.type ===
          "input_text" ||
        part?.type ===
          "output_text"
      ) {
        texts.push(
          String(
            part.text || ""
          )
        );
      }

      if (
        part?.type ===
        "input_image"
      ) {
        texts.push(
          "[المستخدم أرفق صورة]"
        );
      }
    }

    if (texts.length) {
      messages.push({
        role,

        content:
          texts.join("\n")
      });
    }
  }

  if (!messages.length) {
    messages.push({
      role: "user",
      content: "مرحبا"
    });
  }

  return messages;
}


// ========================================
// HTTP
// ========================================

async function postJson(
  url,
  apiKey,
  body,
  extraHeaders = {}
) {
  const response =
    await fetch(
      url,
      {
        method: "POST",

        headers: {
          Authorization:
            `Bearer ${apiKey}`,

          "Content-Type":
            "application/json",

          ...extraHeaders
        },

        body:
          JSON.stringify(
            body
          )
      }
    );

  const raw =
    await response.text();

  let data = {};

  try {
    data =
      raw
        ? JSON.parse(raw)
        : {};
  } catch {}

  if (!response.ok) {
    const error =
      new Error(
        data?.error?.message ||
        raw ||
        `HTTP ${response.status}`
      );

    error.status =
      response.status;

    throw error;
  }

  return data;
}


// ========================================
// GROQ
// ========================================

async function callGroq(
  request
) {
  const key =
    process.env.GROQ_API_KEY;

  if (!key) {
    const error =
      new Error(
        "GROQ_API_KEY غير موجود"
      );

    error.status = 401;

    throw error;
  }

  const body = {
    model:
      "openai/gpt-oss-20b",

    messages:
      toMessages(request),

    max_completion_tokens:
      Math.min(
        Number(
          request
            .max_output_tokens ||
          4096
        ),
        16000
      )
  };

  if (wantsJson(request)) {
    body.response_format = {
      type: "json_object"
    };
  }

  const data =
    await postJson(
      "https://api.groq.com/openai/v1/chat/completions",
      key,
      body
    );

  const text =
    data
      ?.choices
      ?.[0]
      ?.message
      ?.content;

  if (
    typeof text !== "string" ||
    !text.trim()
  ) {
    throw new Error(
      "Groq لم يرجع جواباً"
    );
  }

  return {
    output_text:
      text.trim(),

    provider:
      "groq",

    model:
      data.model ||
      "openai/gpt-oss-20b"
  };
}


// ========================================
// OPENROUTER FREE
// ========================================

async function callOpenRouter(
  request
) {
  const key =
    process.env
      .OPENROUTER_API_KEY;

  if (!key) {
    const error =
      new Error(
        "OPENROUTER_API_KEY غير موجود"
      );

    error.status = 401;

    throw error;
  }

  const messages =
    toMessages(request);

  /*
    نخلي تعليمات JSON داخل النص أيضاً،
    لأن النموذج المجاني الذي يختاره
    OpenRouter قد يتغير.
  */
  if (wantsJson(request)) {
    messages.push({
      role: "system",

      content:
        "أرجع JSON صالح فقط بدون Markdown أو شرح إضافي."
    });
  }

  const body = {
    model:
      "openrouter/free",

    messages,

    max_tokens:
      Math.min(
        Number(
          request
            .max_output_tokens ||
          4096
        ),
        12000
      )
  };

  const data =
    await postJson(
      "https://openrouter.ai/api/v1/chat/completions",
      key,
      body,
      {
        "X-Title":
          "Smart Agent"
      }
    );

  let text =
    data
      ?.choices
      ?.[0]
      ?.message
      ?.content;

  if (Array.isArray(text)) {
    text =
      text
        .map(
          item =>
            item?.text ||
            ""
        )
        .join("\n");
  }

  if (
    typeof text !== "string" ||
    !text.trim()
  ) {
    throw new Error(
      "OpenRouter لم يرجع جواباً"
    );
  }

  return {
    output_text:
      text.trim(),

    provider:
      "openrouter",

    model:
      data.model ||
      "openrouter/free"
  };
}


// ========================================
// GOOGLE / GEMINI / GEMMA
// ========================================

async function callGoogle(
  request
) {
  if (
    !process.env
      .GEMINI_API_KEY
  ) {
    const error =
      new Error(
        "GEMINI_API_KEY غير موجود"
      );

    error.status = 401;

    throw error;
  }

  const client =
    getGoogleClient();

  return await client
    .responses
    .create(request);
}


// ========================================
// DEEPSEEK
// ========================================

async function callDeepSeek(
  request
) {
  const key =
    process.env
      .DEEPSEEK_API_KEY;

  if (!key) {
    const error =
      new Error(
        "DEEPSEEK_API_KEY غير موجود"
      );

    error.status = 401;

    throw error;
  }

  const body = {
    model:
      "deepseek-v4-flash",

    messages:
      toMessages(request),

    max_tokens:
      Math.min(
        Number(
          request
            .max_output_tokens ||
          4096
        ),
        16000
      )
  };

  const data =
    await postJson(
      "https://api.deepseek.com/chat/completions",
      key,
      body
    );

  const text =
    data
      ?.choices
      ?.[0]
      ?.message
      ?.content;

  if (
    typeof text !== "string" ||
    !text.trim()
  ) {
    throw new Error(
      "DeepSeek لم يرجع جواباً"
    );
  }

  return {
    output_text:
      text.trim(),

    provider:
      "deepseek",

    model:
      data.model ||
      "deepseek-v4-flash"
  };
}


// ========================================
// AI ROUTER
// ========================================

async function create(
  request = {}
) {
  let providers;

  const imageRequest =
    containsImage(request);

  const largeRequest =
    isLargeRequest(request);

  const structuredRequest =
    wantsJson(request);

  /*
    التطوير والطلبات الكبيرة:
    نتجنب Groq حتى لا يظهر 413.

    JSON:
    Google أولاً.

    المحادثة الصغيرة:
    Groq أولاً للسرعة.
  */

  if (
    imageRequest ||
    largeRequest ||
    structuredRequest
  ) {

    providers = [
      {
        name: "google",
        call: callGoogle
      },

      {
        name: "openrouter",
        call: callOpenRouter
      },

      {
        name: "deepseek",
        call: callDeepSeek
      }
    ];

  } else {

    providers = [
      {
        name: "groq",
        call: callGroq
      },

      {
        name: "openrouter",
        call: callOpenRouter
      },

      {
        name: "google",
        call: callGoogle
      },

      {
        name: "deepseek",
        call: callDeepSeek
      }
    ];
  }

  console.log(
    "AI ROUTER REQUEST:",
    {
      chars:
        estimateRequestChars(
          request
        ),

      large:
        largeRequest,

      json:
        structuredRequest,

      image:
        imageRequest
    }
  );

  const errors = [];

  for (
    const provider of
      providers
  ) {
    if (
      isCooling(
        provider.name
      )
    ) {
      console.log(
        "AI ROUTER SKIP:",
        provider.name,
        "(cooldown)"
      );

      continue;
    }

    try {
      console.log(
        "AI ROUTER TRY:",
        provider.name
      );

      const result =
        await provider.call(
          request
        );

      markSuccess(
        provider.name
      );

      console.log(
        "AI ROUTER OK:",
        provider.name,
        result.model ||
        ""
      );

      return result;

    } catch (error) {
      const status =
        getStatus(error);

      console.log(
        "AI ROUTER FAILED:",
        provider.name,
        status || "",
        error.message
      );

      errors.push({
        provider:
          provider.name,

        status:
          status || null,

        message:
          String(
            error.message ||
            ""
          ).slice(
            0,
            200
          )
      });

      markFailure(
        provider.name,
        status,
        error.message
      );
    }
  }

  const summary =
    errors
      .map(
        item =>
          `${item.provider}: ${
            item.status ||
            "error"
          }`
      )
      .join(", ");

  throw new Error(
    "كل محركات الذكاء غير متاحة حالياً. " +
    summary
  );
}


// ========================================
// حالة المحركات
// ========================================

function getRouterStatus() {
  const now =
    Date.now();

  const result = {};

  for (
    const name of [
      "groq",
      "openrouter",
      "google",
      "deepseek"
    ]
  ) {
    const state =
      PROVIDER_STATE.get(
        name
      );

    result[name] = {
      cooling:
        Boolean(
          state &&
          state.until > now
        ),

      status:
        state?.status ||
        null,

      retryInSeconds:
        state
          ? Math.max(
              0,
              Math.ceil(
                (
                  state.until -
                  now
                ) /
                1000
              )
            )
          : 0
    };
  }

  return result;
}


module.exports =
  () => ({
    responses: {
      create
    },

    routerStatus:
      getRouterStatus
  });
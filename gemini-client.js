const KEY =
  process.env.GEMINI_API_KEY || "";

const API =
  "https://generativelanguage.googleapis.com/v1beta/models";

/*
  يحول محادثة Smart Agent
  إلى صيغة Gemini/Gemma.
*/
function convertInput(input) {
  if (typeof input === "string") {
    return [
      {
        role: "user",
        parts: [
          {
            text: input
          }
        ]
      }
    ];
  }

  const result = [];

  for (
    const item of
      Array.isArray(input)
        ? input
        : []
  ) {
    const role =
      item.role === "assistant"
        ? "model"
        : "user";

    const parts = [];

    const content =
      Array.isArray(item.content)
        ? item.content
        : [];

    for (
      const part of content
    ) {
      if (
        part.type === "input_text" ||
        part.type === "output_text"
      ) {
        parts.push({
          text:
            String(
              part.text || ""
            )
        });
      }

      if (
        part.type === "input_image" &&
        part.image_url
      ) {
        const match =
          String(
            part.image_url
          ).match(
            /^data:([^;]+);base64,(.+)$/s
          );

        if (match) {
          parts.push({
            inlineData: {
              mimeType:
                match[1],

              data:
                match[2]
            }
          });
        }
      }
    }

    if (parts.length) {
      result.push({
        role,
        parts
      });
    }
  }

  if (!result.length) {
    result.push({
      role: "user",
      parts: [
        {
          text: "مرحبا"
        }
      ]
    });
  }

  return result;
}

/*
  الاتصال المباشر بالنموذج.
*/
async function callModel(
  model,
  request
) {
  if (!KEY) {
    throw new Error(
      "GEMINI_API_KEY غير موجود داخل .env"
    );
  }

  let contents =
    convertInput(
      request.input
    );

  /*
    Gemma لا نعتمد معه على
    systemInstruction.
    نضع التعليمات داخل أول رسالة.
  */
  if (
    request.instructions &&
    model.startsWith("gemma-")
  ) {
    contents.unshift({
      role: "user",
      parts: [
        {
          text:
            `تعليمات النظام:\n${request.instructions}`
        }
      ]
    });
  }

  const body = {
    contents,

    generationConfig: {
      maxOutputTokens:
        Math.min(
          Number(
            request.max_output_tokens ||
            4096
          ),
          16000
        )
    }
  };

  /*
    Gemini يدعم systemInstruction.
  */
  if (
    request.instructions &&
    !model.startsWith("gemma-")
  ) {
    body.systemInstruction = {
      parts: [
        {
          text:
            String(
              request.instructions
            )
        }
      ]
    };
  }

  /*
    التطوير الذاتي يحتاج JSON.
  */
  if (
    /JSON صالح فقط|أرجع JSON/i
      .test(
        String(
          request.instructions ||
          ""
        )
      )
  ) {
    body
      .generationConfig
      .responseMimeType =
        "application/json";
  }

  const response =
    await fetch(
      `${API}/${model}:generateContent`,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          "x-goog-api-key":
            KEY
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
        `${model}: ${response.status} ${
          data?.error?.message ||
          raw
        }`
      );

    error.status =
      response.status;

    throw error;
  }

  const text =
    (
      data
        ?.candidates
        ?.[0]
        ?.content
        ?.parts ||
      []
    )
      .map(
        part =>
          part.text || ""
      )
      .filter(Boolean)
      .join("\n")
      .trim();

  if (!text) {
    throw new Error(
      `${model} لم يرجع نصاً`
    );
  }

  return {
    output_text: text,
    provider: "google",
    model
  };
}

/*
  ترتيب المحركات:

  1. Gemini 3.6 Flash
  2. Gemma 4 المجاني الاحتياطي
*/
async function create(
  request = {}
) {
  const models = [
    "gemini-3.6-flash",
    "gemma-4-26b-a4b-it"
  ];

  let lastError = null;

  for (
    const model of models
  ) {
    try {
      console.log(
        "AI TRY:",
        model
      );

      const result =
        await callModel(
          model,
          request
        );

      console.log(
        "AI WORKING:",
        model
      );

      return result;

    } catch (error) {
      lastError =
        error;

      console.log(
        "AI FAILED:",
        model,
        error.status ||
        "",
        error.message
      );

      /*
        على 429 أو 404 أو مشاكل الخادم
        جرّب النموذج الثاني.
      */
      if (
        [
          404,
          429,
          500,
          502,
          503,
          504
        ].includes(
          error.status
        )
      ) {
        continue;
      }

      throw error;
    }
  }

  throw (
    lastError ||
    new Error(
      "كل نماذج الذكاء غير متاحة حالياً"
    )
  );
}

module.exports =
  () => ({
    responses: {
      create
    }
  });
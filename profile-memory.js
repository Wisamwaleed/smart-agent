
const fs = require("fs");
const path = require("path");

const FILE = path.join(
  __dirname,
  "data",
  "profile-memory.json"
);

function readMemory() {
  try {
    const raw = fs
      .readFileSync(FILE, "utf8")
      .replace(/^\uFEFF/, "");

    const data = JSON.parse(raw);

    return {
      name:
        typeof data.name === "string"
          ? data.name
          : "",
      updatedAt:
        data.updatedAt || null
    };

  } catch {
    return {
      name: "",
      updatedAt: null
    };
  }
}

function saveMemory(data) {
  fs.mkdirSync(
    path.dirname(FILE),
    { recursive: true }
  );

  fs.writeFileSync(
    FILE,
    JSON.stringify(
      {
        name:
          String(
            data.name || ""
          ).trim(),

        updatedAt:
          new Date()
            .toISOString()
      },
      null,
      2
    ),
    "utf8"
  );
}

function handleMemory(message) {
  const text =
    String(message || "")
      .trim();

  const nameMatch =
    text.match(
      /(?:^|\s)اسمي\s+(?:هو\s+)?([^\n،,.!?؟]{2,60})/i
    );

  if (
    nameMatch &&
    nameMatch[1]
  ) {
    const name =
      nameMatch[1].trim();

    saveMemory({
      name
    });

    return (
      "✅ حفظت اسمك: " +
      name
    );
  }

  if (
    /شنو\s+اسمي|شو\s+اسمي|ما\s+اسمي|ما\s+هو\s+اسمي|تتذكر\s+اسمي/i
      .test(text)
  ) {
    const memory =
      readMemory();

    return memory.name
      ? "اسمك " +
          memory.name +
          " 😊"
      : "ما عندي اسم محفوظ بعد. اكتب: اسمي وسام";
  }

  if (
    /انسى\s+اسمي|انس\s+اسمي|احذف\s+اسمي/i
      .test(text)
  ) {
    saveMemory({
      name: ""
    });

    return "✅ نسيت اسمك من الذاكرة.";
  }

  return null;
}

module.exports = {
  handleMemory
};

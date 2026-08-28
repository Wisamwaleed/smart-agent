
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;

const CURRENT_UI =
  path.join(
    ROOT,
    "public",
    "index.html"
  );


function collectIds(html) {
  const result =
    new Set();

  const regex =
    /\bid\s*=\s*["']([^"']+)["']/gi;

  let match;

  while (
    (
      match =
        regex.exec(html)
    )
  ) {
    result.add(
      match[1]
    );
  }

  return result;
}


function collectFunctions(html) {
  const result =
    new Set();

  let match;

  const normal =
    /(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;

  while (
    (
      match =
        normal.exec(html)
    )
  ) {
    result.add(
      match[1]
    );
  }

  const arrow =
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/g;

  while (
    (
      match =
        arrow.exec(html)
    )
  ) {
    result.add(
      match[1]
    );
  }

  return result;
}


function collectFetchUrls(html) {
  const result =
    new Set();

  const regex =
    /fetch\s*\(\s*["']([^"']+)["']/g;

  let match;

  while (
    (
      match =
        regex.exec(html)
    )
  ) {
    result.add(
      match[1]
    );
  }

  return result;
}


function countTag(
  html,
  tag
) {
  const regex =
    new RegExp(
      "<" + tag + "\\\\b",
      "gi"
    );

  return (
    html.match(regex) ||
    []
  ).length;
}


function validateUiChange(
  newContent
) {
  if (
    typeof newContent !==
      "string" ||
    !newContent.trim()
  ) {
    throw new Error(
      "UI GUARD: الواجهة الجديدة فارغة"
    );
  }

  if (
    !fs.existsSync(
      CURRENT_UI
    )
  ) {
    throw new Error(
      "UI GUARD: الواجهة الحالية غير موجودة"
    );
  }

  const oldContent =
    fs.readFileSync(
      CURRENT_UI,
      "utf8"
    );

  const lower =
    newContent
      .toLowerCase();

  if (
    !lower.includes(
      "<html"
    )
  ) {
    throw new Error(
      "UI GUARD: HTML الجديد غير كامل"
    );
  }

  if (
    !lower.includes(
      "<body"
    )
  ) {
    throw new Error(
      "UI GUARD: body غير موجود"
    );
  }


  // ========================================
  // منع حذف أغلب الواجهة
  // ========================================

  if (
    oldContent.length >
      1000 &&
    newContent.length <
      oldContent.length *
        0.55
  ) {
    throw new Error(
      "UI GUARD: التعديل حذف جزءاً كبيراً جداً من الواجهة"
    );
  }


  // ========================================
  // حماية عناصر الواجهة
  // ========================================

  const tags = [
    "button",
    "input",
    "textarea",
    "select",
    "form",
    "script"
  ];

  for (
    const tag of tags
  ) {
    const oldCount =
      countTag(
        oldContent,
        tag
      );

    const newCount =
      countTag(
        newContent,
        tag
      );

    if (
      newCount <
      oldCount
    ) {
      throw new Error(
        "UI GUARD: ممنوع حذف عناصر <" +
        tag +
        ">. القديم=" +
        oldCount +
        " الجديد=" +
        newCount
      );
    }
  }


  // ========================================
  // حماية IDs الموجودة
  // ========================================

  const oldIds =
    collectIds(
      oldContent
    );

  const newIds =
    collectIds(
      newContent
    );

  const missingIds = [];

  for (
    const id of oldIds
  ) {
    if (
      !newIds.has(id)
    ) {
      missingIds.push(id);
    }
  }

  if (
    missingIds.length
  ) {
    throw new Error(
      "UI GUARD: التعديل حاول حذف عناصر مهمة: " +
      missingIds
        .slice(0, 15)
        .join(", ")
    );
  }


  // ========================================
  // حماية وظائف JavaScript
  // ========================================

  const oldFunctions =
    collectFunctions(
      oldContent
    );

  const newFunctions =
    collectFunctions(
      newContent
    );

  const missingFunctions =
    [];

  for (
    const name of
      oldFunctions
  ) {
    if (
      !newFunctions.has(
        name
      )
    ) {
      missingFunctions.push(
        name
      );
    }
  }

  if (
    missingFunctions.length
  ) {
    throw new Error(
      "UI GUARD: التعديل حذف وظائف JavaScript: " +
      missingFunctions
        .slice(0, 15)
        .join(", ")
    );
  }


  // ========================================
  // حماية روابط API
  // ========================================

  const oldUrls =
    collectFetchUrls(
      oldContent
    );

  const newUrls =
    collectFetchUrls(
      newContent
    );

  const missingUrls = [];

  for (
    const url of oldUrls
  ) {
    if (
      !newUrls.has(url)
    ) {
      missingUrls.push(
        url
      );
    }
  }

  if (
    missingUrls.length
  ) {
    throw new Error(
      "UI GUARD: التعديل حذف اتصال API: " +
      missingUrls.join(", ")
    );
  }


  // ========================================
  // حماية المحادثة
  // ========================================

  if (
    oldContent.includes(
      "/chat"
    ) &&
    !newContent.includes(
      "/chat"
    )
  ) {
    throw new Error(
      "UI GUARD: ممنوع حذف اتصال /chat"
    );
  }

  if (
    oldContent.includes(
      "fetch("
    ) &&
    !newContent.includes(
      "fetch("
    )
  ) {
    throw new Error(
      "UI GUARD: التعديل حذف نظام الاتصال بالسيرفر"
    );
  }


  return {
    success: true,

    preservedIds:
      oldIds.size,

    preservedFunctions:
      oldFunctions.size
  };
}


module.exports = {
  validateUiChange
};

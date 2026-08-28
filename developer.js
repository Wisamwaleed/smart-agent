const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { runProjectChecks } = require("./executor");

const {
  validateUiChange
} = require("./ui-guard");

const ROOT = __dirname;

const DATA_DIR = path.join(ROOT, "data");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const PENDING_FILE = path.join(DATA_DIR, "pending-change.json");
const HISTORY_FILE = path.join(DATA_DIR, "development-history.jsonl");

/*
  الملفات التي نسمح للوكيل بتطويرها.

  مهم:
  لا نسمح له بتعديل .env أو مفاتيح API.
*/
const ALLOWED_FILES = new Set([
  "server.js",
  "developer.js",
  "executor.js",
  "recommendation.js",
  "public/index.html",
  "data/products.json",
  "data/users.json",
  "data/events.json"
]);

/*
  هذه الملفات حساسة.
  إذا أراد الوكيل تعديلها يحتاج موافقة صريحة.
*/
const SENSITIVE_FILES = new Set([
  "server.js",
  "developer.js",
  "executor.js"
]);

function ensureFolders() {
  fs.mkdirSync(DATA_DIR, {
    recursive: true
  });

  fs.mkdirSync(BACKUP_DIR, {
    recursive: true
  });
}

function normalizeFile(file) {
  const normalized = String(file || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");

  if (
    normalized.includes("../") ||
    normalized.includes("..\\")
  ) {
    throw new Error("مسار الملف غير مسموح");
  }

  return normalized;
}

function getAllowedPath(file) {
  const normalized = normalizeFile(file);

  if (!ALLOWED_FILES.has(normalized)) {
    throw new Error(
      `غير مسموح تعديل الملف: ${normalized}`
    );
  }

  const fullPath = path.resolve(
    ROOT,
    normalized
  );

  const rootPath = path.resolve(ROOT);

  if (!fullPath.startsWith(rootPath)) {
    throw new Error(
      "محاولة وصول خارج المشروع مرفوضة"
    );
  }

  return fullPath;
}

function writeHistory(event) {
  ensureFolders();

  const entry = {
    time: new Date().toISOString(),
    ...event
  };

  fs.appendFileSync(
    HISTORY_FILE,
    JSON.stringify(entry) + "\n",
    "utf8"
  );
}

function checkJavaScript(file) {
  const fullPath = getAllowedPath(file);

  if (!fs.existsSync(fullPath)) {
    return {
      file,
      ok: false,
      error: "الملف غير موجود"
    };
  }

  const result = spawnSync(
    process.execPath,
    ["--check", fullPath],
    {
      encoding: "utf8"
    }
  );

  return {
    file,
    ok: result.status === 0,
    error:
      result.stderr ||
      result.stdout ||
      ""
  };
}

function checkJson(file) {
  const fullPath = getAllowedPath(file);

  try {
    const content = fs.readFileSync(
      fullPath,
      "utf8"
    );

    JSON.parse(content);

    return {
      file,
      ok: true,
      error: ""
    };
  } catch (error) {
    return {
      file,
      ok: false,
      error: error.message
    };
  }
}

function checkHtml(file) {
  const fullPath = getAllowedPath(file);

  try {
    const content = fs.readFileSync(
      fullPath,
      "utf8"
    );

    if (!content.trim()) {
      throw new Error(
        "ملف HTML فارغ"
      );
    }

    if (!content.includes("<html")) {
      throw new Error(
        "بنية HTML غير صحيحة"
      );
    }

    return {
      file,
      ok: true,
      error: ""
    };
  } catch (error) {
    return {
      file,
      ok: false,
      error: error.message
    };
  }
}

function validateNewContent(
  file,
  content
) {

  if (
    file ===
    "public/index.html"
  ) {
    validateUiChange(
      content
    );
  }
  const normalized =
    normalizeFile(file);

  getAllowedPath(normalized);

  if (
    typeof content !== "string"
  ) {
    throw new Error(
      `محتوى ${normalized} يجب أن يكون نصاً`
    );
  }

  if (!content.trim()) {
    throw new Error(
      `لا يمكن جعل ${normalized} فارغاً`
    );
  }

  if (normalized.endsWith(".json")) {
    JSON.parse(content);
    return;
  }

  if (normalized.endsWith(".js")) {
    ensureFolders();

    const tempFile = path.join(
      DATA_DIR,
      `__developer_check_${Date.now()}.js`
    );

    fs.writeFileSync(
      tempFile,
      content,
      "utf8"
    );

    const result = spawnSync(
      process.execPath,
      ["--check", tempFile],
      {
        encoding: "utf8"
      }
    );

    try {
      fs.unlinkSync(tempFile);
    } catch {}

    if (result.status !== 0) {
      throw new Error(
        result.stderr ||
        result.stdout ||
        "JavaScript غير صالح"
      );
    }

    return;
  }

  if (
    normalized.endsWith(".html")
  ) {
    if (
      !content.toLowerCase()
        .includes("<html")
    ) {
      throw new Error(
        "محتوى HTML غير صالح"
      );
    }
  }
}

function scanProject() {
  const results = [];

  /*
    فحص executor الأساسي
  */
  try {
    const executorResult =
      runProjectChecks();

    results.push({
      file: "project-checks",
      ok: true,
      result:
        executorResult || "OK",
      error: ""
    });
  } catch (error) {
    results.push({
      file: "project-checks",
      ok: false,
      error: error.message
    });
  }

  const javascriptFiles = [
    "server.js",
    "developer.js",
    "executor.js",
    "recommendation.js"
  ];

  for (
    const file of javascriptFiles
  ) {
    if (
      fs.existsSync(
        getAllowedPath(file)
      )
    ) {
      results.push(
        checkJavaScript(file)
      );
    }
  }

  const jsonFiles = [
    "data/products.json",
    "data/users.json",
    "data/events.json"
  ];

  for (const file of jsonFiles) {
    if (
      fs.existsSync(
        getAllowedPath(file)
      )
    ) {
      results.push(
        checkJson(file)
      );
    }
  }

  if (
    fs.existsSync(
      getAllowedPath(
        "public/index.html"
      )
    )
  ) {
    results.push(
      checkHtml(
        "public/index.html"
      )
    );
  }

  return results;
}

function projectIsHealthy() {
  const results =
    scanProject();

  const failed =
    results.filter(
      item => item.ok === false
    );

  return {
    ok: failed.length === 0,
    results,
    failed
  };
}

function createProposal(input) {
  ensureFolders();

  let changes = [];

  /*
    يدعم النظام القديم:
    {
      file,
      content,
      reason
    }

    ويدعم النظام الجديد:
    {
      changes: [...]
    }
  */

  if (
    Array.isArray(
      input.changes
    )
  ) {
    changes = input.changes;
  } else if (
    input.file &&
    typeof input.content ===
      "string"
  ) {
    changes = [
      {
        file: input.file,
        content: input.content,
        reason:
          input.reason || ""
      }
    ];
  } else {
    throw new Error(
      "لا توجد تغييرات صالحة"
    );
  }

  if (changes.length === 0) {
    throw new Error(
      "قائمة التعديلات فارغة"
    );
  }

  const cleanChanges =
    changes.map(change => {
      const file =
        normalizeFile(
          change.file
        );

      getAllowedPath(file);

      validateNewContent(
        file,
        change.content
      );

      return {
        file,
        content:
          change.content,
        reason:
          change.reason || ""
      };
    });

  const sensitive =
    cleanChanges.some(change =>
      SENSITIVE_FILES.has(
        change.file
      )
    );

  const proposal = {
    id:
      Date.now().toString(),
    title:
      input.title ||
      "تطوير المشروع",
    reason:
      input.reason || "",
    changes: cleanChanges,
    sensitive,
    status: "pending",
    createdAt:
      new Date().toISOString()
  };

  fs.writeFileSync(
    PENDING_FILE,
    JSON.stringify(
      proposal,
      null,
      2
    ),
    "utf8"
  );

  writeHistory({
    type:
      "proposal-created",
    proposalId:
      proposal.id,
    title:
      proposal.title,
    files:
      cleanChanges.map(
        change => change.file
      ),
    sensitive
  });

  return {
    id: proposal.id,
    title: proposal.title,
    reason: proposal.reason,
    files:
      proposal.changes.map(
        change => change.file
      ),
    sensitive:
      proposal.sensitive,
    createdAt:
      proposal.createdAt
  };
}

function getPendingProposal() {
  ensureFolders();

  if (
    !fs.existsSync(
      PENDING_FILE
    )
  ) {
    return null;
  }

  const proposal =
    JSON.parse(
      fs.readFileSync(
        PENDING_FILE,
        "utf8"
      )
    );

  return {
    id: proposal.id,
    title:
      proposal.title,
    reason:
      proposal.reason,
    sensitive:
      proposal.sensitive,
    files:
      proposal.changes.map(
        change => ({
          file:
            change.file,
          reason:
            change.reason
        })
      ),
    createdAt:
      proposal.createdAt
  };
}

function createBackup(
  proposal
) {
  ensureFolders();

  const backupId =
    `${Date.now()}-${proposal.id}`;

  const backupFolder =
    path.join(
      BACKUP_DIR,
      backupId
    );

  fs.mkdirSync(
    backupFolder,
    {
      recursive: true
    }
  );

  const manifest = {
    backupId,
    proposalId:
      proposal.id,
    createdAt:
      new Date()
        .toISOString(),
    files: []
  };

  for (
    const change of
      proposal.changes
  ) {
    const target =
      getAllowedPath(
        change.file
      );

    const existed =
      fs.existsSync(target);

    const safeName =
      change.file.replace(
        /[\\/]/g,
        "__"
      );

    const backupFile =
      path.join(
        backupFolder,
        safeName
      );

    if (existed) {
      fs.copyFileSync(
        target,
        backupFile
      );
    }

    manifest.files.push({
      file: change.file,
      existed,
      backupFile:
        existed
          ? backupFile
          : null
    });
  }

  fs.writeFileSync(
    path.join(
      backupFolder,
      "manifest.json"
    ),
    JSON.stringify(
      manifest,
      null,
      2
    ),
    "utf8"
  );

  return manifest;
}

function atomicWrite(
  target,
  content
) {
  const dir =
    path.dirname(target);

  fs.mkdirSync(dir, {
    recursive: true
  });

  const temp =
    `${target}.developer-temp`;

  fs.writeFileSync(
    temp,
    content,
    "utf8"
  );

  fs.renameSync(
    temp,
    target
  );
}

function restoreBackup(
  manifest
) {
  for (
    const item of
      manifest.files
  ) {
    const target =
      getAllowedPath(
        item.file
      );

    if (
      item.existed &&
      item.backupFile &&
      fs.existsSync(
        item.backupFile
      )
    ) {
      fs.copyFileSync(
        item.backupFile,
        target
      );
    } else if (
      !item.existed &&
      fs.existsSync(target)
    ) {
      fs.unlinkSync(target);
    }
  }

  writeHistory({
    type: "rollback",
    proposalId:
      manifest.proposalId,
    backupId:
      manifest.backupId
  });
}

function approvalIsValid(
  command
) {
  const normalized =
    String(command || "")
      .trim()
      .toLowerCase();

  return [
    "نفذ",
    "نفّذ",
    "موافق",
    "وافق",
    "execute",
    "approve"
  ].includes(normalized);
}

function applyPendingChange(
  command = ""
) {
  ensureFolders();

  if (
    !fs.existsSync(
      PENDING_FILE
    )
  ) {
    throw new Error(
      "لا يوجد تطوير مقترح"
    );
  }

  const proposal =
    JSON.parse(
      fs.readFileSync(
        PENDING_FILE,
        "utf8"
      )
    );

  /*
    الملفات الحساسة تحتاج موافقة.
  */
  if (
    proposal.sensitive &&
    !approvalIsValid(command)
  ) {
    throw new Error(
      "هذا التطوير يعدل ملفات حساسة. اكتب: نفّذ"
    );
  }

  /*
    نفحص المحتوى مرة ثانية
    قبل التنفيذ.
  */
  for (
    const change of
      proposal.changes
  ) {
    validateNewContent(
      change.file,
      change.content
    );
  }

  const backup =
    createBackup(proposal);

  try {
    for (
      const change of
        proposal.changes
    ) {
      const target =
        getAllowedPath(
          change.file
        );

      atomicWrite(
        target,
        change.content
      );
    }

    /*
      بعد التعديل نفحص المشروع.
    */
    const health =
      projectIsHealthy();

    if (!health.ok) {
      restoreBackup(
        backup
      );

      writeHistory({
        type:
          "development-failed",
        proposalId:
          proposal.id,
        reason:
          "فشل الفحص بعد التطوير",
        errors:
          health.failed
      });

      throw new Error(
        "فشل التطوير. تم إرجاع النسخة السابقة تلقائياً."
      );
    }

    fs.unlinkSync(
      PENDING_FILE
    );

    writeHistory({
      type:
        "development-success",
      proposalId:
        proposal.id,
      backupId:
        backup.backupId,
      files:
        proposal.changes.map(
          change =>
            change.file
        )
    });

    return {
      success: true,
      proposalId:
        proposal.id,
      files:
        proposal.changes.map(
          change =>
            change.file
        ),
      backupId:
        backup.backupId,
      message:
        "تم تنفيذ التطوير وفحص المشروع بنجاح"
    };
  } catch (error) {
    /*
      إذا حدث خطأ أثناء الكتابة
      نحاول الرجوع للنسخة السابقة.
    */
    try {
      restoreBackup(
        backup
      );
    } catch (
      rollbackError
    ) {
      writeHistory({
        type:
          "rollback-error",
        error:
          rollbackError.message
      });
    }

    throw error;
  }
}

function cancelPendingChange() {
  ensureFolders();

  if (
    fs.existsSync(
      PENDING_FILE
    )
  ) {
    const proposal =
      JSON.parse(
        fs.readFileSync(
          PENDING_FILE,
          "utf8"
        )
      );

    fs.unlinkSync(
      PENDING_FILE
    );

    writeHistory({
      type:
        "proposal-cancelled",
      proposalId:
        proposal.id
    });
  }

  return {
    success: true,
    message:
      "تم إلغاء التطوير المقترح"
  };
}

function getProjectSnapshot() {
  const snapshot = {};

  for (
    const file of
      ALLOWED_FILES
  ) {
    try {
      const fullPath =
        getAllowedPath(file);

      snapshot[file] =
        fs.existsSync(
          fullPath
        )
          ? fs.readFileSync(
              fullPath,
              "utf8"
            )
          : "";
    } catch {
      snapshot[file] = "";
    }
  }

  return snapshot;
}

function getDevelopmentHistory(
  limit = 20
) {
  ensureFolders();

  if (
    !fs.existsSync(
      HISTORY_FILE
    )
  ) {
    return [];
  }

  const lines =
    fs.readFileSync(
      HISTORY_FILE,
      "utf8"
    )
      .split("\n")
      .filter(Boolean);

  return lines
    .slice(-limit)
    .reverse()
    .map(line => {
      try {
        return JSON.parse(
          line
        );
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

module.exports = {
  scanProject,
  projectIsHealthy,
  createProposal,
  getPendingProposal,
  applyPendingChange,
  cancelPendingChange,
  getProjectSnapshot,
  getDevelopmentHistory
};
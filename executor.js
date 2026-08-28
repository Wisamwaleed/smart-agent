const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = __dirname;

const DATA_DIR = path.join(ROOT, "data");
const BACKUP_DIR = path.join(DATA_DIR, "backups");

/*
  أنواع الملفات المسموح التعامل معها.
*/
const ALLOWED_EXTENSIONS = new Set([
  ".js",
  ".json",
  ".html",
  ".css",
  ".md",
  ".txt",
  ".kt",
  ".xml"
]);

/*
  مجلدات ممنوع على الوكيل تعديلها.
*/
const BLOCKED_DIRECTORIES = [
  ".git",
  "node_modules",
  "data/backups"
];

/*
  ملفات ممنوع تعديلها نهائياً.
*/
const BLOCKED_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  "package-lock.json"
]);

function ensureFolders() {
  fs.mkdirSync(DATA_DIR, {
    recursive: true
  });

  fs.mkdirSync(BACKUP_DIR, {
    recursive: true
  });
}

function normalizePath(relativePath) {
  if (!relativePath) {
    throw new Error("اسم الملف فارغ");
  }

  return String(relativePath)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
}

function safePath(relativePath) {
  const normalized = normalizePath(
    relativePath
  );

  if (
    normalized.includes("../") ||
    normalized.includes("..\\")
  ) {
    throw new Error(
      "غير مسموح الوصول خارج المشروع"
    );
  }

  const fullPath = path.resolve(
    ROOT,
    normalized
  );

  const rootPath = path.resolve(ROOT);

  if (
    fullPath !== rootPath &&
    !fullPath.startsWith(
      rootPath + path.sep
    )
  ) {
    throw new Error(
      "غير مسموح الوصول خارج المشروع"
    );
  }

  return fullPath;
}

function checkBlockedPath(file) {
  const normalized = normalizePath(file);

  if (BLOCKED_FILES.has(normalized)) {
    throw new Error(
      `الملف محمي ولا يمكن تعديله: ${normalized}`
    );
  }

  for (
    const blocked of
      BLOCKED_DIRECTORIES
  ) {
    if (
      normalized === blocked ||
      normalized.startsWith(
        blocked + "/"
      )
    ) {
      throw new Error(
        `المجلد محمي: ${blocked}`
      );
    }
  }
}

function validateExtension(file) {
  const extension = path
    .extname(file)
    .toLowerCase();

  if (
    !ALLOWED_EXTENSIONS.has(
      extension
    )
  ) {
    throw new Error(
      `نوع الملف غير مسموح: ${extension || "بدون امتداد"}`
    );
  }
}

function fileHash(file) {
  const target = safePath(file);

  if (!fs.existsSync(target)) {
    return null;
  }

  const content =
    fs.readFileSync(target);

  return crypto
    .createHash("sha256")
    .update(content)
    .digest("hex");
}

function backupFile(file) {
  ensureFolders();

  checkBlockedPath(file);

  const target = safePath(file);

  if (!fs.existsSync(target)) {
    return null;
  }

  const safeName = normalizePath(file)
    .replace(
      /[\\/:*?"<>|]/g,
      "_"
    );

  const backup = path.join(
    BACKUP_DIR,
    `${Date.now()}-${safeName}`
  );

  fs.copyFileSync(
    target,
    backup
  );

  return backup;
}

function validateJavaScript(content) {
  ensureFolders();

  const temp = path.join(
    DATA_DIR,
    `__syntax_check_${Date.now()}.js`
  );

  try {
    fs.writeFileSync(
      temp,
      content,
      "utf8"
    );

    const result = spawnSync(
      process.execPath,
      ["--check", temp],
      {
        cwd: ROOT,
        encoding: "utf8",
        shell: false,
        timeout: 15000,
        maxBuffer:
          5 * 1024 * 1024
      }
    );

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      throw new Error(
        result.stderr ||
        result.stdout ||
        "JavaScript غير صالح"
      );
    }

    return true;
  } finally {
    try {
      if (fs.existsSync(temp)) {
        fs.unlinkSync(temp);
      }
    } catch {}
  }
}

function validateJson(content) {
  JSON.parse(content);
  return true;
}

function validateHtml(content) {
  const text = String(content)
    .toLowerCase();

  if (!text.trim()) {
    throw new Error(
      "ملف HTML فارغ"
    );
  }

  if (
    !text.includes("<html") &&
    !text.includes("<!doctype")
  ) {
    throw new Error(
      "بنية HTML غير صحيحة"
    );
  }

  return true;
}

function validateContent(
  file,
  content
) {
  checkBlockedPath(file);
  validateExtension(file);

  if (
    typeof content !== "string"
  ) {
    throw new Error(
      "محتوى الملف يجب أن يكون نصاً"
    );
  }

  if (!content.trim()) {
    throw new Error(
      `لا يمكن جعل الملف فارغاً: ${file}`
    );
  }

  const extension = path
    .extname(file)
    .toLowerCase();

  if (extension === ".json") {
    validateJson(content);
  }

  if (extension === ".js") {
    validateJavaScript(content);
  }

  if (extension === ".html") {
    validateHtml(content);
  }

  return true;
}

function atomicWrite(
  target,
  content
) {
  const directory =
    path.dirname(target);

  fs.mkdirSync(
    directory,
    {
      recursive: true
    }
  );

  const temp =
    `${target}.smart-agent-temp`;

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

function writeFileSafe(
  file,
  content
) {
  checkBlockedPath(file);

  const target =
    safePath(file);

  validateContent(
    file,
    content
  );

  const oldHash =
    fileHash(file);

  const backup =
    backupFile(file);

  try {
    atomicWrite(
      target,
      content
    );

    const newHash =
      fileHash(file);

    return {
      success: true,
      file,
      backup,
      oldHash,
      newHash
    };
  } catch (error) {
    if (
      backup &&
      fs.existsSync(backup)
    ) {
      fs.copyFileSync(
        backup,
        target
      );
    }

    throw error;
  }
}

function restoreBackup(
  file,
  backup
) {
  checkBlockedPath(file);

  const target =
    safePath(file);

  if (
    !backup ||
    !fs.existsSync(backup)
  ) {
    throw new Error(
      "النسخة الاحتياطية غير موجودة"
    );
  }

  fs.copyFileSync(
    backup,
    target
  );

  return {
    success: true,
    file,
    hash:
      fileHash(file)
  };
}

/*
  ========================================
  أوامر مسموح للوكيل تشغيلها
  ========================================

  لا يوجد:
  rm
  del
  powershell
  cmd
  bash
  curl
  wget
  npm install

  حتى لا يستطيع تنفيذ أوامر خطرة.
*/

const COMMAND_RULES = {
  node(args) {
    return (
      args.length === 2 &&
      args[0] === "--check" &&
      args[1].endsWith(".js")
    );
  },

  npm(args) {
    if (!args.length) {
      return false;
    }

    const simpleCommands = [
      "test",
      "audit"
    ];

    if (
      simpleCommands.includes(
        args[0]
      ) &&
      args.length === 1
    ) {
      return true;
    }

    if (
      args[0] === "run" &&
      args.length === 2
    ) {
      const allowedScripts = [
        "test",
        "lint",
        "check",
        "build"
      ];

      return allowedScripts.includes(
        args[1]
      );
    }

    return false;
  },

  git(args) {
    if (!args.length) {
      return false;
    }

    const allowed = [
      "status",
      "diff",
      "log",
      "branch"
    ];

    return allowed.includes(
      args[0]
    );
  }
};

function getExecutable(command) {
  if (
    process.platform === "win32" &&
    command === "npm"
  ) {
    return "npm.cmd";
  }

  return command;
}

function runCommand(
  command,
  args = [],
  options = {}
) {
  const rule =
    COMMAND_RULES[command];

  if (!rule) {
    throw new Error(
      `الأمر غير مسموح: ${command}`
    );
  }

  if (!rule(args)) {
    throw new Error(
      `خيارات الأمر غير مسموحة: ${command} ${args.join(" ")}`
    );
  }

  const executable =
    getExecutable(command);

  const result = spawnSync(
    executable,
    args,
    {
      cwd: ROOT,
      encoding: "utf8",
      shell: false,
      timeout:
        options.timeout ||
        60000,
      maxBuffer:
        5 * 1024 * 1024
    }
  );

  return {
    command:
      `${command} ${args.join(" ")}`
        .trim(),

    success:
      !result.error &&
      result.status === 0,

    exitCode:
      result.status,

    stdout:
      result.stdout || "",

    stderr:
      result.stderr || "",

    error:
      result.error
        ? result.error.message
        : null
  };
}

/*
  ========================================
  فحص ملف واحد
  ========================================
*/

function checkFile(file) {
  const target =
    safePath(file);

  if (!fs.existsSync(target)) {
    return {
      file,
      success: false,
      error:
        "الملف غير موجود"
    };
  }

  const extension = path
    .extname(file)
    .toLowerCase();

  try {
    if (extension === ".js") {
      const result =
        runCommand(
          "node",
          [
            "--check",
            file
          ]
        );

      return {
        file,
        success:
          result.success,
        error:
          result.stderr ||
          result.error ||
          ""
      };
    }

    if (extension === ".json") {
      JSON.parse(
        fs.readFileSync(
          target,
          "utf8"
        )
      );

      return {
        file,
        success: true,
        error: ""
      };
    }

    if (extension === ".html") {
      validateHtml(
        fs.readFileSync(
          target,
          "utf8"
        )
      );

      return {
        file,
        success: true,
        error: ""
      };
    }

    return {
      file,
      success: true,
      error: ""
    };
  } catch (error) {
    return {
      file,
      success: false,
      error:
        error.message
    };
  }
}

/*
  ========================================
  تقرير كامل للمشروع
  ========================================
*/

function collectProjectChecks() {
  const files = [
    "server.js",
    "developer.js",
    "executor.js",
    "recommendation.js",
    "package.json",
    "public/index.html",
    "data/products.json",
    "data/users.json",
    "data/events.json"
  ];

  const results = [];

  for (const file of files) {
    const target =
      safePath(file);

    if (fs.existsSync(target)) {
      results.push(
        checkFile(file)
      );
    } else {
      results.push({
        file,
        success: false,
        error:
          "الملف غير موجود"
      });
    }
  }

  return {
    success:
      results.every(
        item =>
          item.success
      ),

    checkedAt:
      new Date()
        .toISOString(),

    results
  };
}

/*
  هذه الدالة يستعملها developer.js.

  إذا يوجد خطأ نرمي Error حتى developer.js
  يعرف أن التطوير فشل ويرجع Backup.
*/

function runProjectChecks(
  options = {}
) {
  const {
    throwOnFailure = true
  } = options;

  const report =
    collectProjectChecks();

  if (
    !report.success &&
    throwOnFailure
  ) {
    const failed =
      report.results.filter(
        item =>
          !item.success
      );

    const message =
      failed
        .map(
          item =>
            `${item.file}: ${item.error}`
        )
        .join("\n");

    const error =
      new Error(
        "فشل فحص المشروع:\n" +
        message
      );

    error.projectReport =
      report;

    throw error;
  }

  return report;
}

module.exports = {
  safePath,
  fileHash,
  backupFile,
  writeFileSafe,
  restoreBackup,
  runCommand,
  checkFile,
  collectProjectChecks,
  runProjectChecks
};
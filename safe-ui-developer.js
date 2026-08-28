
function createSafeUiDeveloper(deps) {
  const client =
    deps.client;

  const getProjectSnapshot =
    deps.getProjectSnapshot;

  const createProposal =
    deps.createProposal;


  function normalize(text) {
    return String(
      text || ""
    )
      .trim()
      .replace(
        /\s+/g,
        " "
      );
  }


  function isSafeUiStyleRequest(
    message
  ) {
    const text =
      normalize(message);

    const actions = [
      "طور",
      "طوّر",
      "حسن",
      "حسّن",
      "غير",
      "غيّر"
    ];

    const styles = [
      "واجهة",
      "تصميم",
      "شكل",
      "ألوان",
      "الوان",
      "ثيم",
      "ستايل",
      "خط",
      "خطوط"
    ];

    /*
      إذا طلب المستخدم إضافة
      وظيفة أو عنصر جديد،
      نخليه يروح للمطور العام.
    */
    const structural = [
      "أضف زر",
      "اضف زر",
      "زر جديد",
      "احذف",
      "إحذف",
      "حذف",
      "ميزة جديدة",
      "وظيفة جديدة",
      "صفحة جديدة"
    ];

    return (
      actions.some(
        function (word) {
          return text.includes(
            word
          );
        }
      ) &&

      styles.some(
        function (word) {
          return text.includes(
            word
          );
        }
      ) &&

      !structural.some(
        function (word) {
          return text.includes(
            word
          );
        }
      )
    );
  }


  function stripCodeFence(
    raw
  ) {
    let text =
      String(raw || "")
        .trim();

    /*
  علامة سياج الكود بدون كتابتها مباشرة
  حتى يبقى الملف سليم.
*/
    const fence =
      String.fromCharCode(
        96,
        96,
        96
      );

    if (
      text
        .toLowerCase()
        .startsWith(
          fence + "css"
        )
    ) {
      text =
        text
          .slice(
            (
              fence +
              "css"
            ).length
          )
          .trim();

    } else if (
      text.startsWith(
        fence
      )
    ) {
      text =
        text
          .slice(
            fence.length
          )
          .trim();
    }

    if (
      text.endsWith(
        fence
      )
    ) {
      text =
        text
          .slice(
            0,
            -fence.length
          )
          .trim();
    }

    return text;
  }


  function cleanCssOnly(
    raw
  ) {
    const css =
      stripCodeFence(
        raw
      );

    if (!css) {
      throw new Error(
        "الذكاء لم يرجع CSS للتصميم"
      );
    }

    /*
      منع إدخال أشياء
      غير CSS آمنة.
    */
    const blocked = [
      /<\s*script/i,
      /<\s*\/\s*style/i,
      /@import\b/i,
      /javascript\s*:/i
    ];

    if (
      blocked.some(
        function (
          pattern
        ) {
          return pattern.test(
            css
          );
        }
      )
    ) {
      throw new Error(
        "تم رفض CSS غير آمن"
      );
    }

    return css;
  }


  function injectSafeTheme(
    html,
    css
  ) {
    const themeBlock =
      "\n<style id=\"smart-agent-ai-theme\">\n" +
      css +
      "\n</style>\n";

    /*
      إذا الوكيل طور التصميم
      مرة ثانية، نستبدل
      تصميمه السابق فقط.
    */
    let output =
      String(html || "")
        .replace(
          /\s*<style\s+id=["']smart-agent-ai-theme["'][^>]*>[\s\S]*?<\/style>\s*/i,
          "\n"
        );

    if (
      /<\/head>/i.test(
        output
      )
    ) {
      return output.replace(
        /<\/head>/i,
        themeBlock +
        "</head>"
      );
    }

    if (
      /<\/body>/i.test(
        output
      )
    ) {
      return output.replace(
        /<\/body>/i,
        themeBlock +
        "</body>"
      );
    }

    return (
      output +
      themeBlock
    );
  }


  function makePreview(
    html
  ) {
    /*
      لا نرسل JavaScript
      إلى مصمم الواجهة أصلاً.
    */
    return String(
      html || ""
    )
      .replace(
        /<script\b[\s\S]*?<\/script>/gi,
        "<!-- JavaScript محفوظ ولن يتم تعديله -->"
      )
      .slice(
        0,
        12000
      );
  }


  async function
  createSafeUiStyleDevelopment(
    userRequest
  ) {
    const snapshot =
      getProjectSnapshot();

    const oldContent =
      String(
        snapshot[
          "public/index.html"
        ] || ""
      );

    if (
      !oldContent.trim()
    ) {
      throw new Error(
        "public/index.html غير موجود أو فارغ"
      );
    }

    const instructions = [
      "أنت مصمم واجهات محترف لمشروع Smart Agent.",

      "مهمتك تحسين شكل الواجهة فقط.",

      "أرجع CSS فقط بدون HTML أو JavaScript أو شرح.",

      "ممنوع حذف أو تغيير أي id.",

      "ممنوع حذف أو تغيير أي زر أو input أو textarea.",

      "ممنوع تغيير أي وظيفة JavaScript موجودة.",

      "خصوصاً: speak, updateSoundButton, toggleSound, addChatMessage, addThinkingMessage, resolveThinkingMessage, isDeveloperCommand, setSendingState, sendMessage.",

      "ممنوع تغيير اتصال /chat.",

      "ممنوع استخدام @import أو JavaScript داخل CSS.",

      "مسموح تحسين الألوان والخطوط والمسافات والظلال والحواف والبطاقات والاستجابة للهاتف.",

      "حافظ على قابلية القراءة والتباين."
    ].join(
      "\n"
    );

    const input = [
      "طلب المستخدم:",

      String(
        userRequest || ""
      ),

      "",

      "هذه معاينة بنية الواجهة الحالية.",

      "JavaScript غير معروض عمداً لأنه محمي:",

      "",

      makePreview(
        oldContent
      )
    ].join(
      "\n"
    );

    const response =
      await client
        .responses
        .create({
          model:
            "gpt-5.6",

          reasoning: {
            effort:
              "medium"
          },

          max_output_tokens:
            3500,

          instructions,

          input
        });

    const css =
      cleanCssOnly(
        response
          .output_text
      );

    /*
      نضيف CSS إلى الملف القديم
      بدون إعادة كتابة HTML
      أو JavaScript.
    */
    const newContent =
      injectSafeTheme(
        oldContent,
        css
      );

    /*
      UI Guard بعده يفحص
      النسخة قبل التنفيذ.
    */
    const proposal =
      createProposal({
        file:
          "public/index.html",

        content:
          newContent,

        reason:
          "تحسين تصميم الواجهة عبر CSS فقط مع الحفاظ على جميع الأزرار والوظائف وJavaScript"
      });

    return {
      action:
        "modify",

      file:
        "public/index.html",

      reason:
        "تحسين آمن للواجهة عبر CSS فقط",

      proposal
    };
  }


  return {
    isSafeUiStyleRequest,
    createSafeUiStyleDevelopment
  };
}


module.exports =
  createSafeUiDeveloper;

# مجلد التقارير الوثائقية والفنية (Project Reports Directory)

يحتوي هذا المجلد على جميع التقارير الرسمية والأمنية لمنظومة **PortunusCOIN × SentientNodes** بصيغتي **PDF** و **Markdown**، بالإضافة إلى أدوات التوليد الآلي:

---

## 📚 قائمة التقارير المتوفرة (Available Reports)

| التقرير | الصيغة | اللغة | الحجم / الصفحات | الوصف والمحتوى |
| :--- | :---: | :---: | :---: | :--- |
| **[REMEDIATION_GUIDE_AR.pdf](REMEDIATION_GUIDE_AR.pdf)** | **PDF** | العربية | 12 صفحة (1.5 MB) | **دليل المعالجة الهندسية والبرمجية الشاملة:** حلول كود Solidity لـ EIP-712 و Soulbound Tokens، وتأمين الصنبور، وتحسين خط الذكاء الاصطناعي وخادم المنصة، مع كود دعم الـ RTL الكامل. |
| **[AUDIT_REPORT_AR.pdf](AUDIT_REPORT_AR.pdf)** | **PDF** | العربية | 9 صفحات (1.5 MB) | **تقرير التدقيق الفني والأمني الشامل:** فحص ثغرات العقود الذكية، وتحديات خط الذكاء الاصطناعي وIPFS، وأمن الخادم، مع مصفوفة المخاطر. |
| **[SentientNodes_Project_Report_AR.pdf](SentientNodes_Project_Report_AR.pdf)** | **PDF** | العربية | 58 صفحة (7.9 MB) | **تقرير المشروع الأكاديمي الكامل باللغة العربية:** التوثيق الشامل لمعمارية النظام، واقتصاديات الرمز، ولقطات الشاشة التوضيحية لخطوات التنفيذ. |
| **[SentientNodes_Project_Report_EN.pdf](SentientNodes_Project_Report_EN.pdf)** | **PDF** | الإنجليزية | 57 صفحة (7.1 MB) | **Full Project Report in English:** Complete project documentation, architecture, tokenomics, and test execution details. |
| **[REMEDIATION_GUIDE_AR.md](REMEDIATION_GUIDE_AR.md)** | **Markdown** | العربية | 15 KB | النسخة النصية الكاملة لدليل المعالجة والحلول البرمجية. |
| **[AUDIT_REPORT_AR.md](AUDIT_REPORT_AR.md)** | **Markdown** | العربية | 20 KB | النسخة النصية الكاملة لتقرير التدقيق الفني والأمني. |

---

## 🛠️ أدوات بناء وتحديث التقارير (Build Scripts)

1. **إعادة بناء تقرير التدقيق الأمني كـ PDF:**
   ```bash
   python reports/build_audit_pdf.py
   ```
   *يولد الملف: `reports/AUDIT_REPORT_AR.pdf` مع تطبيق خطوط Noto الكوفية والنسخ.*

2. **إعادة بناء تقارير المشروع الأكاديمية (عربي / إنجليزي):**
   ```bash
   python reports/build_reports.py        # بناء اللغتين معاً
   python reports/build_reports.py ar     # النسخة العربية فقط
   python reports/build_reports.py en     # النسخة الإنجليزية فقط
   ```

3. **تخصيص بيانات الغلاف:**
   * يمكنك تعديل اسم الطالب، والجامعة، والمشرف في الملف: `reports/report_config.json`، ثم إعادة تشغيل سكريبتات البناء لتحديث أغلفة جميع ملفات الـ PDF تلقائياً.

---

## 📁 هيكلية المجلد (Directory Structure)

* `AUDIT_REPORT_AR.pdf` — التقرير الأمني الفني بصيغة PDF.
* `AUDIT_REPORT_AR.md` — التقرير الأمني الفني بصيغة Markdown.
* `SentientNodes_Project_Report_AR.pdf` — تقرير المشروع العام بالعربية.
* `SentientNodes_Project_Report_EN.pdf` — تقرير المشروع العام بالإنجليزية.
* `build_audit_pdf.py` — كود بايثون لتوليد ملف الـ PDF الأمني عبر Playwright.
* `build_reports.py` — كود بايثون لتوليد تقارير المشروع العامة عبر Playwright.
* `report_config.json` — ملف إعدادات الترويسة والبيانات التعريفية.
* `fonts/` — حزم الخطوط المستخدمة محلياً (Noto Kufi, Noto Naskh, Inter, JetBrains Mono).
* `templates/` — قوالب الـ HTML و CSS المسؤولة عن تنسيق صفحات الـ PDF.

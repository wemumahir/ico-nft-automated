# تنظيم مشروع NFT POLYGON

هذا مشروع مستقل مخصص لـ Polygon Amoy Testnet. الملفات مرتبة حسب نوعها ووظيفتها.

| النوع | المجلد أو الملف | المحتوى |
|---|---|---|
| العقود | `contracts/` | عقود PortunusCoin وSentientNodes وعقد الاختبار. |
| إعدادات الشبكة | `config/` و`hardhat.config.js` و`.env.example` | إعداد Hardhat والمتغيرات التي ينسخ المستخدم منها ملف `.env` المحلي. |
| سكربتات التشغيل | `scripts/` | النشر إلى Amoy والتحقق منه، وتوليد محافظ الاختبار (`wallets:create`)، وفحص الجاهزية والتكلفة قبل النشر (`preflight:amoy`)، ومساعد مشترك في `scripts/lib/`. |
| الاختبارات | `test/` | اختبارات Mocha لعقدي PortunusCoin وSentientNodes وإعادة الدخول وغاز النشر، وتُشغَّل بـ `npm test`. |
| سجل النشر | `deployments/` | العناوين المنشورة محلياً بعد نجاح النشر. |
| الواجهة | `app/` | مكان واجهة dApp المستقبلية الموصولة بـ MetaMask. |
| الوثائق | `docs/` و`README.md` | تعليمات المشروع وخريطة البنية هذه. |
| الاعتمادات | `package.json` و`package-lock.json` و`node_modules/` | مكتبات Node.js المطلوبة محلياً. |

## مجلدات مولدة من Hardhat

`artifacts/` و`cache/` مخرجات مولدة. تبقى في الجذر لأن Hardhat يستخدم هذه المسارات افتراضياً، وهما مستثنيان من Git ويمكن توليدهما مجدداً عبر `npm run compile`.

## ترتيب العمل

ابدأ من `contracts/` و`config/`، ثم شغّل `scripts/deploy-amoy.js` عبر `npm run deploy:amoy`. بعد النشر، يحفظ السكربت العناوين في `deployments/amoy.json`.

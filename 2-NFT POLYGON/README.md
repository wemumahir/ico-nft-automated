# NFT POLYGON — Polygon Amoy

مشروع مستقل لنشر نسخة PortunusCOIN وSentientNodes على **Polygon Amoy Testnet**. لا يستخدم Ganache ولا يعيد استعمال حساباته أو بياناته أو مخرجاته.

## ما يتضمنه الآن

- مصادر العقود المحصنة في `contracts/` مع استيراد OpenZeppelin القياسي المثبت في `package.json`.
- إعداد Hardhat مخصص لـ Amoy فقط: Chain ID `80002`.
- سكربت نشر يمنع التشغيل على أي شبكة أخرى.
- ملف `.env.example` بلا مفاتيح، وسجل نشر عام محلي في `deployments/amoy.json` بعد النشر.
- فاحص مستقل يتأكد من Chain ID ووجود bytecode في عناوين العقود.

## البدء لاحقاً

1. استخدم Node.js LTS ثم نفذ `npm install` و`npm run compile`.
2. نفذ `npm test` للتأكد من نجاح اختبارات العقود محلياً (شبكة Hardhat الداخلية، بلا أي معاملة حقيقية).
3. نفذ `npm run wallets:create` لإنشاء ملف `.env` ومحفظتي مدير وOracle تجريبيتين (تطبع العناوين فقط، ولا تستبدل مفتاحاً موجوداً).
4. أضف Polygon Amoy إلى MetaMask واطلب POL تجريبي من Faucet لعنوان المدير.
5. نفذ `npm run preflight:amoy` (قراءة فقط) لمعرفة الرصيد والتكلفة المقدّرة؛ يطبع `READY` أو المبلغ الناقص.
6. نفذ `npm run deploy:amoy`، ثم `npm run check:amoy`.

لن يعمل النشر من دون `DEPLOYER_PRIVATE_KEY`، ولن يعمل على Mainnet لأن السكربت يتحقق من Chain ID `80002` قبل إرسال أي معاملة.

## الفصل عن مشروع Ganache

`NFT GANACHE` يبقى بيئة التطوير المحلية الكاملة. هذا المشروع لا يعيد استعمال اعتمادات `node_modules` أو `.venv` أو بيانات وظائف الذكاء الاصطناعي أو مفاتيح محلية من المشروع الآخر.

## تنظيم الملفات

خريطة المجلدات حسب النوع موجودة في [docs/STRUCTURE.md](docs/STRUCTURE.md). تُترك مجلدات Hardhat المولدة (`artifacts/` و`cache/`) في الجذر لأن Hardhat يتوقعها هناك.

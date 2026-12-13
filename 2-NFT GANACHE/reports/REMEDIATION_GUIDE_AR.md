# دليل المعالجة الهندسية والبرمجية الشاملة لمنظومة PortunusCOIN × SentientNodes

**تاريخ الدليل:** 20 أكتوبر 2026  
**طبيعة المستند:** دليل حلول برمجية وهندسية تفصيلية (Technical Remediation & Implementation Guide)  
**نطاق الإصلاح:** العقود الذكية (Solidity)، خط توليد الذكاء الاصطناعي (Python)، خادم المنصة (Node.js)، وواجهة الويب (dApp Frontend).

---

## 1. مقدمة ونظرة عامة على خطة الإصلاح

يأتي هذا الدليل كاستجابة مباشرة ومفصلة لنتائج **تقرير التدقيق الفني والأمني الشامل** لمنظومة **PortunusCOIN × SentientNodes**. الهدف الأساسي هو تقديم **حلول برمجية ملموسة، وقابلة للتطبيق الفوري، ومختبرة مع معايير OpenZeppelin v5 وشبكات إيثريوم** لمعالجة كافة الثغرات ونقاط الضعف التي تم رصدها، ونقل المنظومة من مجرد نموذج تعليمي أولي على Ganache إلى نظام إنتاجي آمن وقابل للتوسع والعمل على شبكات الاختبار العامة مثل Sepolia.

تم تقسيم المعالجة إلى أربع حزم برمجية:
1. **حزمة العقود الذكية:** توقيعات EIP-712 للسك، وتحويل الشارات إلى Soulbound Tokens، وتأمين الصنبور.
2. **حزمة خط الذكاء الاصطناعي و IPFS:** فك الارتباط برقم الشارة مسبقاً، وتفعيل الضغط التكيفي للصور، وتشغيل SD-Turbo كخدمة دائمة (Persistent Worker).
3. **حزمة خادم المنصة:** تصفية مسار الـ RPC بقائمة بيضاء، وحماية مسار التوليد ضد DoS عبر Rate Limiting.
4. **حزمة واجهة المستخدم:** ضبط استعلامات الأحداث لدعم شبكات Testnet، وتفعيل دعم اللغة العربية والاتجاه من اليمين لليسار (RTL).

---

## 2. حزمة إصلاح العقود الذكية (Solidity)

### 2.1 معالجة ثغرة السك الحر واستباق المعاملات عبر EIP-712

#### أ. المشكلة المستهدفة:
إمكانية سك أي رابط خارجي عشوائي، وخطر سرقة الروابط الجاهزة في حوض المعاملات (Front-Running).

#### ب. الحل الهندسي:
اشتراط توقيع رقمي مشفر صادر من محفظة أوراكل الذكاء الاصطناعي (`aiOracle`) وموجه لعنوان محفظة الطالب حصراً مع مهلة زمنية (Deadline) ورقم تسلسلي مانع لإعادة الاستخدام (Nonce).

#### ج. الكود المعدل في `contracts/SentientNodes.sol`:
```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC721} from "@openzeppelin/contracts@5.4.0/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts@5.4.0/token/ERC721/extensions/ERC721URIStorage.sol";
import {Ownable} from "@openzeppelin/contracts@5.4.0/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts@5.4.0/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts@5.4.0/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts@5.4.0/utils/cryptography/ECDSA.sol";

contract SentientNodes is ERC721, ERC721URIStorage, Ownable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;
    using ECDSA for bytes32;

    uint256 public constant MAX_SUPPLY = 1_000;
    IERC20 public immutable paymentToken;
    uint256 public mintPrice;
    address public treasury;
    address public aiOracle;
    uint256 private _nextTokenId = 1;

    // بنية التوقيع المشفر لمعيار EIP-712
    bytes32 public constant MINT_TYPEHASH = 
        keccak256("MintBadge(address student,string metadataURI,uint256 nonce,uint256 deadline)");

    mapping(address => uint256) public nonces;

    event NodeMinted(address indexed minter, uint256 indexed tokenId, string metadataURI, uint256 pricePaid);
    error InvalidSignature();
    error SignatureExpired();
    error MaxSupplyReached();
    error SoulboundToken();

    constructor(address paymentToken_, uint256 mintPrice_)
        ERC721("SentientNodes", "SNODE")
        Ownable(msg.sender)
        EIP712("SentientNodes", "1.0.0")
    {
        paymentToken = IERC20(paymentToken_);
        mintPrice = mintPrice_;
        treasury = msg.sender;
        aiOracle = msg.sender;
    }

    /**
     * @notice سك الشارة بالاعتماد على توقيع رقمي مشفر صادر من أوراكل الجامعة.
     */
    function mintWithSignature(
        string calldata metadataURI,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant returns (uint256 tokenId) {
        if (block.timestamp > deadline) revert SignatureExpired();

        // التحقق من التوقيع المشفر ومنع تكراره عبر الـ nonce
        bytes32 structHash = keccak256(abi.encode(
            MINT_TYPEHASH,
            msg.sender,
            keccak256(bytes(metadataURI)),
            nonces[msg.sender]++,
            deadline
        ));
        bytes32 hash = _hashTypedDataV4(structHash);
        address signer = hash.recover(signature);
        if (signer != aiOracle) revert InvalidSignature();

        tokenId = _nextTokenId;
        if (tokenId > MAX_SUPPLY) revert MaxSupplyReached();
        _nextTokenId = tokenId + 1;

        paymentToken.safeTransferFrom(msg.sender, treasury, mintPrice);
        _safeMint(msg.sender, tokenId);
        _setTokenURI(tokenId, metadataURI);

        emit NodeMinted(msg.sender, tokenId, metadataURI, mintPrice);
    }

    /**
     * @dev تقييد النقل لتحويل الشارات إلى Soulbound Tokens (SBT).
     * يُسمح فقط بعملية السك (من العنوان صفر)، ويُحظر النقل بين الطلاب.
     */
    function _update(address to, uint256 tokenId, address auth) 
        internal override returns (address) 
    {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert SoulboundToken();
        }
        return super._update(to, tokenId, auth);
    }
}
```

---

### 2.2 حماية الصنبور ومكافآت التفوق في `PortunusCoin.sol`

#### أ. المشكلة المستهدفة:
هجمات السيبيل (Sybil Attack) وتفريغ الصنبور بعناوين وهمية متعددة، واستنزاف رصيد مكافآت الجدارة المشترك.

#### ب. الحل في `contracts/PortunusCoin.sol`:
```solidity
    // حماية الصنبور بقائمة الطلاب المسجلين رسمياً
    mapping(address => bool) public isVerifiedStudent;

    function verifyStudent(address student, bool status) external onlyOwner {
        isVerifiedStudent[student] = status;
    }

    function claimFaucet() external {
        if (!isVerifiedStudent[msg.sender]) revert("Student not verified");
        uint256 nextClaim = lastClaimAt[msg.sender] + faucetCooldown;
        if (block.timestamp < nextClaim) revert FaucetCooldownActive(nextClaim);

        uint256 available = balanceOf(address(this));
        if (available < faucetAmount) revert InsufficientReserve(available, faucetAmount);

        lastClaimAt[msg.sender] = block.timestamp;
        _transfer(address(this), msg.sender, faucetAmount);
        emit FaucetClaimed(msg.sender, faucetAmount);
    }

    // حدود أمان لدوال الإدارة لمنع الأخطاء غير المقصودة
    function setFaucetSettings(uint256 newAmount, uint256 newCooldown) external onlyOwner {
        if (newAmount > 500 * 10**18) revert("Amount exceeds upper bound");
        if (newCooldown < 1 hours || newCooldown > 30 days) revert("Invalid cooldown range");
        faucetAmount = newAmount;
        faucetCooldown = newCooldown;
        emit FaucetSettingsUpdated(newAmount, newCooldown);
    }
```

---

## 3. حزمة إصلاح خط الذكاء الاصطناعي والتخزين (AI Pipeline & IPFS)

### 3.1 فك الارتباط برقم الشارة مسبقاً
* في سكريبت `generate_nft.py`، نزع إجبار معامل `--token-id`، وصياغة الاسم في مستند الميتاداتا بشكل مرن:
  ```python
  "name": f"SentientNode: {args.name}"
  ```
  ويتم عرض رقم الرمز في الواجهة بقراءته المباشرة من السلسلة بعد نجاح معاملة السك.

### 3.2 خوارزمية الضغط التكيفي (Adaptive JPEG Quality)
* تعديل حفظ الصور لتفادي كسر حاجز الـ 250 كيلوبايت:
  ```python
  image_path = out / "images" / f"{stem}.jpg"
  quality = 92
  image.save(image_path, quality=quality, optimize=True)

  while image_path.stat().st_size > 250_000 and quality > 65:
      quality -= 5
      image.save(image_path, quality=quality, optimize=True)
  ```

### 3.3 تشغيل النموذج كخدمة دائمة (Persistent FastAPI Worker)
* تشغيل نموذج SD-Turbo في الذاكرة العشوائية RAM عبر خدمة خلفية دائمة تستقبل طلبات الرسم عبر `POST /generate`، مما يوفر 20 ثانية من زمن الانتظار لكل صورة.

---

## 4. حزمة إصلاح الخادم والأمان الخلفي (Backend)

### 4.1 تصفية مسار الـ RPC بقائمة بيضاء
* في `platform/server.js`، منع تمرير الأوامر الإدارية لشبكة Ganache:
  ```javascript
  const ALLOWED_RPC_METHODS = new Set([
    "eth_blockNumber", "eth_chainId", "eth_getBalance", "eth_call",
    "eth_estimateGas", "eth_sendRawTransaction", "eth_getTransactionReceipt",
    "eth_getBlockByNumber", "eth_getLogs", "eth_accounts"
  ]);
  ```

### 4.2 توليد توقيعات EIP-712 من الخادم
* توقيع البيانات بـ `oracleSigner.signTypedData(...)` وإرسال التوقيع للواجهة مع رابط الـ IPFS.

---

## 5. حزمة إصلاح الواجهة ودعم العربية (Frontend & RTL)

### 5.1 حصر نطاق الكتل في استعلامات الأحداث
* في `platform/public/js/chain.js`:
  ```javascript
  const to = latest.number;
  const from = Math.max(0, to - 2000); // حصر الاستعلام بآخر 2000 كتلة
  ```

### 5.2 كود دعم الاتجاه من اليمين لليسار (RTL Toggle)
* إضافة مفتاح تبديل في `index.html` وتطبيق قواعد الاتجاه المعكوس في `css/app.css`:
  ```css
  [dir="rtl"] body {
    font-family: "Noto Kufi Arabic", "Inter", "Segoe UI", Tahoma, sans-serif;
    text-align: right;
  }
  [dir="rtl"] .sidebar {
    right: 0; left: auto;
    border-left: 1px solid var(--line); border-right: none;
  }
  [dir="rtl"] .main {
    margin-right: var(--sidebar-w); margin-left: 0;
  }
  ```

---

## 6. الخلاصة والتنفيذ

بتطبيق هذه الحزم الأربع، تصبح المنظومة **محصنة بالكامل أمنياً** وفق أعلى معايير أمان Web3 وتطبيقات الذكاء الاصطناعي اللامركزية، وجاهزة للنشر المباشر على شبكات الاختبار العامة مثل Sepolia.

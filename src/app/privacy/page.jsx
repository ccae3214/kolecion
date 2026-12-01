import PrivacyPolicy from '@/components/PrivacyPolicy';

// 隱私權政策與 Cookie 說明：不需登入即可閱讀。內容在 src/data/privacy-policy.js。
export const metadata = {
  title: '隱私權政策 Privacy Policy｜克雷迅 Kolecion',
  description: '克雷迅人力仲介管理系統如何收集、使用與保護個人資料，以及使用的 Cookie。',
};

export default function PrivacyPage() {
  return <PrivacyPolicy />;
}

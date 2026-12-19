import HrCallProvider from '@/components/HrCallProvider';
import '@/components/hr-call.css';

// 通話視窗掛在 /hr 的共用版面（layout）：站內切換分頁／頁面時不會卸載，
// 視訊通話不會因為換頁就中斷；離開 /hr（登出回首頁）才會結束。
// 一律掛載，不要在這裡用伺服器 session 決定掛不掛：layout 在站內導航時不會重新渲染，
// 從登入頁登入進來時 layout 還是未登入那一版，通話元件永遠不會出現，按通話按鈕毫無反應。
// 是否已登入改由 HrCallProvider 用 useSession 判斷，未登入時不連通話信令。
export default function HrLayout({ children }) {
  return (
    <>
      {children}
      <HrCallProvider />
    </>
  );
}

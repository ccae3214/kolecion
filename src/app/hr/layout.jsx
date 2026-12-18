import { auth } from '@/auth';
import HrCallProvider from '@/components/HrCallProvider';
import '@/components/hr-call.css';

// 通話視窗掛在 /hr 的共用版面（layout）：站內切換分頁／頁面時不會卸載，
// 視訊通話不會因為換頁就中斷；離開 /hr（登出回首頁）才會結束。
// 未登入（登入頁）不掛，避免還沒登入就連通話信令。
export default async function HrLayout({ children }) {
  const session = await auth();
  return (
    <>
      {children}
      {session?.user ? <HrCallProvider /> : null}
    </>
  );
}

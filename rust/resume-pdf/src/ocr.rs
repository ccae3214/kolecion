//! 掃描頁 OCR：先用 pdf_oxide 把頁面轉成 PNG，再呼叫 Tesseract。
//! 環境變數：RESUME_OCR_BIN（預設 tesseract）、RESUME_OCR_LANGS（預設自動挑 eng+chi_tra）、
//! RESUME_OCR_DPI（預設 200）、RESUME_OCR_TIMEOUT_SECS（每頁，預設 60）。

use pdf_oxide::rendering::{render_page, RenderOptions};
use pdf_oxide::PdfDocument;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

pub struct Ocr {
    bin: String,
    langs: String,
    dpi: u32,
    timeout: Duration,
}

fn env_number(name: &str, default: u64) -> u64 {
    std::env::var(name).ok().and_then(|value| value.trim().parse().ok()).filter(|value| *value > 0).unwrap_or(default)
}

impl Ocr {
    /// Tesseract 不存在或沒有任何可用語言時回傳 None。
    pub fn detect() -> Option<Ocr> {
        let bin = std::env::var("RESUME_OCR_BIN").ok().filter(|value| !value.trim().is_empty()).unwrap_or_else(|| "tesseract".into());
        let listing = Command::new(&bin).arg("--list-langs").stdin(Stdio::null()).output().ok()?;
        if !listing.status.success() {
            return None;
        }
        let installed: Vec<String> = String::from_utf8_lossy(&listing.stdout)
            .lines()
            .skip(1)
            .map(|line| line.trim().to_string())
            .filter(|line| !line.is_empty())
            .collect();
        let langs = match std::env::var("RESUME_OCR_LANGS").ok().filter(|value| !value.trim().is_empty()) {
            Some(custom) => custom,
            None => {
                // 履歷以英文為主，中文標籤用繁體；缺哪個就少哪個。
                let chosen: Vec<&str> = ["eng", "chi_tra"].into_iter().filter(|lang| installed.iter().any(|item| item == lang)).collect();
                if chosen.is_empty() { return None; }
                chosen.join("+")
            }
        };
        Some(Ocr { bin, langs, dpi: env_number("RESUME_OCR_DPI", 200).clamp(100, 400) as u32, timeout: Duration::from_secs(env_number("RESUME_OCR_TIMEOUT_SECS", 60)) })
    }

    pub fn recognize_page(&self, doc: &PdfDocument, page: usize) -> Result<String, String> {
        let image = render_page(doc, page, &RenderOptions::with_dpi(self.dpi)).map_err(|e| e.to_string())?;
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let png = dir.path().join("page.png");
        image.save(&png).map_err(|e| e.to_string())?;
        self.run(&png)
    }

    // 渲染出的 PNG 沒有 DPI 資訊，Tesseract 會自己猜（常猜錯，例如把 200 DPI 猜成 304），
    // 猜錯會讓表格頁的版面分析漏掉整塊文字；所以明確傳入渲染時用的 DPI。
    fn run(&self, png: &std::path::Path) -> Result<String, String> {
        let mut child = Command::new(&self.bin)
            .arg(png)
            .arg("stdout")
            .args(["-l", &self.langs, "--psm", "4", "--dpi", &self.dpi.to_string()])
            .env("OMP_THREAD_LIMIT", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut stdout = child.stdout.take().ok_or("no stdout")?;
        let reader = std::thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = stdout.read_to_end(&mut buffer);
            buffer
        });
        let started = Instant::now();
        loop {
            match child.try_wait().map_err(|e| e.to_string())? {
                Some(status) if status.success() => break,
                Some(_) => return Err("ocr failed".into()),
                None if started.elapsed() > self.timeout => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("ocr timeout".into());
                }
                None => std::thread::sleep(Duration::from_millis(40)),
            }
        }
        let bytes = reader.join().map_err(|_| "reader panicked".to_string())?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

//! resume-pdf <file.pdf>
//!
//! 履歷 PDF 解析器（給 Next.js API 以子行程呼叫）。成功與失敗都只在 stdout 輸出一個 JSON 物件，
//! 程序結束碼一律為 0；錯誤用 `code` 欄位回報，讓前端依語言顯示對應訊息。
//!
//! - 有文字層的頁面：直接取文字（含座標，依列重組）。
//! - 沒有文字層的頁面（掃描檔）：轉成圖片後交給 Tesseract OCR。
//! - 第 1 頁的履歷照片：優先取內嵌圖片，找不到再用頁面渲染裁切。

mod ocr;
mod photo;
mod scan_photo;
mod text;

use pdf_oxide::PdfDocument;
use serde::Serialize;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::{env, fs};

const MAX_BYTES: usize = 15 * 1024 * 1024;
const MAX_PAGES: usize = 20;
/// 頁面可見字元少於這個數量，就當成沒有文字層（掃描頁）。
const MIN_TEXT_CHARS: usize = 20;

#[derive(Serialize, Default)]
struct Output {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
    pages: usize,
    text: String,
    /// "text-layer" | "ocr" | "mixed" | "none"
    #[serde(rename = "textSource")]
    text_source: &'static str,
    #[serde(rename = "ocrPages")]
    ocr_pages: usize,
    #[serde(rename = "photoDataUrl")]
    photo_data_url: String,
}

fn fail(code: &'static str, pages: usize) -> Output {
    Output { ok: false, code: Some(code), pages, text_source: "none", ..Default::default() }
}

fn visible_chars(text: &str) -> usize {
    text.chars().filter(|c| !c.is_whitespace()).count()
}

fn run(path: &str) -> Output {
    let data = match fs::read(path) {
        Ok(data) => data,
        Err(_) => return fail("invalid_pdf", 0),
    };
    if data.is_empty() || data.len() > MAX_BYTES || !data.windows(5).take(1024).any(|w| w == b"%PDF-") {
        return fail("invalid_pdf", 0);
    }
    let doc = match PdfDocument::from_bytes(data) {
        Ok(doc) => doc,
        Err(_) => return fail("invalid_pdf", 0),
    };
    if doc.is_encrypted() && !matches!(doc.authenticate(b""), Ok(true)) {
        return fail("encrypted", 0);
    }
    let pages = match doc.page_count() {
        Ok(count) if count > 0 => count,
        _ => return fail("invalid_pdf", 0),
    };
    if pages > MAX_PAGES {
        return fail("too_many_pages", pages);
    }

    // 逐頁取文字層；太少字的頁面記下來稍後 OCR。
    let mut page_texts: Vec<String> = Vec::with_capacity(pages);
    let mut scanned: Vec<usize> = Vec::new();
    for page in 0..pages {
        let extracted = catch_unwind(AssertUnwindSafe(|| text::page_text(&doc, page))).unwrap_or_else(|_| Err(String::new()));
        let extracted = extracted.unwrap_or_default();
        if visible_chars(&extracted) < MIN_TEXT_CHARS {
            scanned.push(page);
        }
        page_texts.push(extracted);
    }

    let mut ocr_pages = 0usize;
    let mut ocr_missing = false;
    if !scanned.is_empty() {
        match ocr::Ocr::detect() {
            None => ocr_missing = true,
            Some(engine) => {
                for page in &scanned {
                    let recognized = catch_unwind(AssertUnwindSafe(|| engine.recognize_page(&doc, *page))).unwrap_or_else(|_| Err(String::new()));
                    if let Ok(recognized) = recognized {
                        if visible_chars(&recognized) > visible_chars(&page_texts[*page]) {
                            page_texts[*page] = recognized;
                            ocr_pages += 1;
                        }
                    }
                }
            }
        }
    }

    let text = page_texts.join("\n");
    let text_source = match (ocr_pages, scanned.len() < pages) {
        (0, _) => "text-layer",
        (_, true) => "mixed",
        (_, false) => "ocr",
    };
    let photo_data_url = catch_unwind(AssertUnwindSafe(|| photo::extract(&doc))).ok().flatten().unwrap_or_default();

    if text.trim().is_empty() {
        let mut output = fail(if ocr_missing { "ocr_unavailable" } else { "no_text" }, pages);
        output.photo_data_url = photo_data_url;
        return output;
    }
    Output { ok: true, code: None, pages, text, text_source, ocr_pages, photo_data_url }
}

fn main() {
    let Some(path) = env::args().nth(1) else {
        println!("{}", serde_json::to_string(&fail("invalid_pdf", 0)).unwrap());
        return;
    };
    let output = catch_unwind(AssertUnwindSafe(|| run(&path))).unwrap_or_else(|_| fail("invalid_pdf", 0));
    println!("{}", serde_json::to_string(&output).unwrap());
}

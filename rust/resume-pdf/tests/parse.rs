//! 以編譯好的 resume-pdf 執行檔跑 tests/fixtures/resume-pdf 裡的 PDF。
use std::path::PathBuf;
use std::process::Command;

fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/resume-pdf").join(name)
}

fn run(name: &str, envs: &[(&str, &str)]) -> serde_json::Value {
    let mut command = Command::new(env!("CARGO_BIN_EXE_resume-pdf"));
    command.arg(fixture(name));
    for (key, value) in envs {
        command.env(key, value);
    }
    let output = command.output().expect("run resume-pdf");
    assert!(output.status.success(), "exit code must always be 0");
    serde_json::from_slice(&output.stdout).expect("stdout is one JSON object")
}

fn tesseract_ready() -> bool {
    Command::new("tesseract").arg("--list-langs").output().map(|o| String::from_utf8_lossy(&o.stdout).contains("eng")).unwrap_or(false)
}

#[test]
fn text_pdf_returns_rows_and_photo() {
    let result = run("resume-text.pdf", &[]);
    assert_eq!(result["ok"], true);
    assert_eq!(result["textSource"], "text-layer");
    let text = result["text"].as_str().unwrap();
    assert!(text.contains("Name: Maria Santos"), "{text}");
    assert!(text.contains("Date of Birth: 1990-05-17"), "{text}");
    assert!(result["photoDataUrl"].as_str().unwrap().starts_with("data:image/jpeg;base64,"));
}

#[test]
fn low_resolution_photo_uses_rendered_crop() {
    let result = run("resume-smallphoto.pdf", &[]);
    assert_eq!(result["ok"], true);
    assert!(result["photoDataUrl"].as_str().unwrap().starts_with("data:image/jpeg;base64,"));
}

#[test]
fn bad_files_report_codes() {
    for (name, code) in [("not-a-pdf.pdf", "invalid_pdf"), ("encrypted.pdf", "encrypted"), ("many-pages.pdf", "too_many_pages")] {
        let result = run(name, &[]);
        assert_eq!(result["ok"], false, "{name}");
        assert_eq!(result["code"], code, "{name}");
    }
    assert_eq!(run("many-pages.pdf", &[])["pages"], 21);
}

#[test]
fn missing_file_is_invalid_pdf() {
    let output = Command::new(env!("CARGO_BIN_EXE_resume-pdf")).arg("/nonexistent/file.pdf").output().unwrap();
    let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(result["code"], "invalid_pdf");
}

#[test]
fn scanned_pdf_is_read_with_ocr() {
    if !tesseract_ready() {
        eprintln!("skipped: tesseract (eng) not installed");
        return;
    }
    let result = run("resume-scan.pdf", &[]);
    assert_eq!(result["ok"], true);
    assert_eq!(result["textSource"], "ocr");
    assert_eq!(result["ocrPages"], 1);
    let text = result["text"].as_str().unwrap();
    assert!(text.contains("Maria Santos") && text.contains("09171234567"), "{text}");
}

#[test]
fn scanned_pdf_without_ocr_engine_reports_unavailable() {
    let result = run("resume-scan.pdf", &[("RESUME_OCR_BIN", "/nonexistent/tesseract")]);
    assert_eq!(result["ok"], false);
    assert_eq!(result["code"], "ocr_unavailable");
}

fn photo_size(result: &serde_json::Value) -> Option<(u32, u32)> {
    use base64::Engine;
    let url = result["photoDataUrl"].as_str().unwrap_or("");
    let encoded = url.strip_prefix("data:image/jpeg;base64,")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).ok()?;
    let image = image::load_from_memory(&bytes).ok()?;
    Some((image.width(), image.height()))
}

// 整頁掃描檔沒有獨立的照片圖片，要在掃描圖上找人像區塊（沒有 Tesseract 時文字會失敗，但照片照常回傳）。
#[test]
fn full_page_scan_yields_cropped_portrait() {
    let result = run("resume-scan-photo.pdf", &[]);
    let (w, h) = photo_size(&result).expect("portrait extracted from the scanned page");
    let aspect = w as f32 / h as f32;
    assert!((0.4..0.8).contains(&aspect), "portrait aspect, got {w}x{h}");
    assert!(w < 700 && h <= 800, "must be a crop, not the whole page: {w}x{h}");
}

#[test]
fn scan_with_embedded_photo_block_is_found() {
    let result = run("resume-scan.pdf", &[]);
    assert!(photo_size(&result).is_some(), "photo block on the scanned page");
}

#[test]
fn scan_without_photo_returns_no_photo() {
    let result = run("resume-scan-nophoto.pdf", &[]);
    assert_eq!(result["photoDataUrl"], "");
}

// 表格式的掃描頁：渲染出的 PNG 沒有 DPI 資訊，若沒明確傳 --dpi，Tesseract 會猜錯解析度而漏掉整列文字。
#[test]
fn scanned_table_page_keeps_every_row() {
    if !tesseract_ready() {
        eprintln!("skipped: tesseract (eng) not installed");
        return;
    }
    let result = run("resume-scan-photo.pdf", &[]);
    assert_eq!(result["ok"], true);
    let text = result["text"].as_str().unwrap();
    assert!(text.contains("Reference No: TEST-0001"), "{text}");
    for row in 0..12 {
        assert!(text.contains(&format!("Sample field {row}:")), "row {row} missing: {text}");
    }
}

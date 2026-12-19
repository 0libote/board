use std::{env, fs, io, path::Path};
fn compress(dir: &Path, out: &Path) -> io::Result<()> {
    fs::create_dir_all(out)?;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let target = out.join(entry.file_name());
        if path.is_dir() {
            compress(&path, &target)?
        } else if matches!(
            path.extension().and_then(|s| s.to_str()),
            Some("html" | "css" | "js" | "svg")
        ) {
            let mut dest = brotli::CompressorWriter::new(fs::File::create(target)?, 4096, 8, 22);
            io::copy(&mut fs::File::open(path)?, &mut dest)?;
        }
    }
    Ok(())
}
fn main() -> io::Result<()> {
    println!("cargo:rerun-if-changed=dist");
    let dir = std::path::PathBuf::from(env::var("OUT_DIR").unwrap()).join("br");
    if dir.exists() {
        fs::remove_dir_all(&dir)?
    }
    compress(Path::new("dist"), &dir)
}

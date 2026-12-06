function createWorkoutBlob(raw) {
  // Blob normalizes lone surrogates in string parts. For those raw storage
  // values, keep the exact code units as UTF-16LE with a byte-order mark.
  if (!/[\uD800-\uDFFF]/u.test(raw)) return new Blob([raw], { type: "application/json" });
  const bytes = new DataView(new ArrayBuffer((raw.length + 1) * 2));
  bytes.setUint16(0, 0xfeff, true);
  for (let index = 0; index < raw.length; index += 1) {
    bytes.setUint16((index + 1) * 2, raw.charCodeAt(index), true);
  }
  return new Blob([bytes], { type: "application/octet-stream" });
}

/** Request a download; browsers cannot confirm that the user saved the file. */
export function requestWorkoutDownload(raw, filename) {
  if (typeof raw !== "string") return false;
  let url;
  let link;
  try {
    url = URL.createObjectURL(createWorkoutBlob(raw));
    link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    return true;
  } catch {
    return false;
  } finally {
    link?.remove();
    if (url) setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

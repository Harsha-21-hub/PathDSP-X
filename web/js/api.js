// Talks to the PathDSP-X API. Every call returns data or throws an Error whose message can be shown as it is.
async function call(method, path, body) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method, headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error("The PathDSP-X program is not answering. Check that its window (start.bat) is still open.");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `The request failed (${res.status}).`);
    err.detail = data && data.detail;
    throw err;
  }
  return data;
}
export const get = (path) => call("GET", path);
export const post = (path, body = {}) => call("POST", path, body);
export const del = (path) => call("DELETE", path);
export const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")
  .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
export async function upload(file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", "/api/train/data?name=" + encodeURIComponent(file.name));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
    x.onload = () => {
      let d = null; try { d = JSON.parse(x.responseText); } catch (e) { /* */ }
      x.status < 300 ? resolve(d) : reject(new Error((d && d.error) || "The upload failed."));
    };
    x.onerror = () => reject(new Error("The upload failed. Is the program still running?"));
    x.send(file);
  });
}

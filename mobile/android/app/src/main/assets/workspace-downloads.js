(marker => {
  if (location.origin !== "https://www.stamm-phoenix.de") return;
  const connect = receive => {
    const listener = event => {
      if (event.data !== marker || event.ports.length !== 1) return;
      window.removeEventListener("message", listener);
      receive(event.ports[0]);
    };
    window.addEventListener("message", listener);
  };
  if (window.phoenixAndroidDownloadPort) {
    connect(window.phoenixAndroidDownloadPort);
    return;
  }
  let port;
  let reply;
  let sending = false;
  window.phoenixAndroidDownloadPort = connection => {
    port?.close();
    reply?.(false);
    port = connection;
    port.onmessage = event => reply?.(event.data === "ok");
  };
  connect(window.phoenixAndroidDownloadPort);

  const local = url => url.startsWith(`blob:${location.origin}/`) || url.startsWith("data:");
  const send = async (type, options = {}) => {
    const accepted = await new Promise(resolve => {
      reply = resolve;
      port.postMessage(JSON.stringify({ type, ...options }));
    });
    reply = undefined;
    if (!accepted) throw new Error("Download abgebrochen");
  };
  const download = async (url, name, mime) => {
    if (!port || !local(url) || sending) return;
    sending = true;
    try {
      const response = await fetch(url);
      const file = await response.blob();
      await send("begin", { name, mime: file.type || mime, length: file.size });
      const chunkSize = 128 * 1024;
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        const chunk = file.slice(offset, offset + chunkSize);
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result.split(",", 2)[1]);
          reader.readAsDataURL(chunk);
        });
        await send("chunk", { data });
      }
      await send("end");
    } catch {
      port.postMessage(JSON.stringify({ type: "cancel" }));
    } finally {
      sending = false;
    }
  };

  // Click events from a detached anchor never reach document. jsPDF and the app's
  // saveFile helper use those anchors, while visible download links use regular clicks.
  const handles = anchor => port && anchor?.hasAttribute("download") && local(anchor.href);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (handles(this)) download(this.href, this.download, "");
    else click.call(this);
  };
  document.addEventListener("click", event => {
    const anchor = event.target instanceof Element ? event.target.closest("a[download]") : null;
    if (handles(anchor)) {
      event.preventDefault();
      download(anchor.href, anchor.download, "");
    }
  });
  window.phoenixAndroidDownload = download;
})

(() => {
  const cache = new XXModel.UserCache();
  let settings = { ...XXI18n.defaults },
    epoch = -1,
    scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      render();
    });
  }
  const postSelector = 'article, [data-testid="tweet"]';
  const profileHandle = (link) => {
    try {
      const url = new URL(link.href, location.href);
      return url.origin === location.origin && /^\/[a-zA-Z0-9_]{1,15}\/?$/.test(url.pathname)
        ? url.pathname.replaceAll("/", "").toLowerCase() : null;
    } catch { return null; }
  };
  function authorRegion(post) {
    const owned = (node) => node.closest(postSelector) === post;
    const explicit = [...post.querySelectorAll('[data-testid="User-Name"], [id$="-author"]')].find(owned);
    // A timestamp permalink identifies the primary post, unlike body mentions,
    // affiliate badges, avatars, and quoted-post profile links.
    const permalink = [...post.querySelectorAll('a[href]')].find((a) => {
      if (!owned(a) || !a.querySelector('time') && !a.id.endsWith('-time')) return false;
      return /^\/[a-zA-Z0-9_]{1,15}\/status\/\d+\/?$/.test(new URL(a.href, location.href).pathname);
    });
    if (!permalink) return explicit || null;
    const handle = new URL(permalink.href, location.href).pathname.split('/')[1].toLowerCase();
    if (explicit && [...explicit.querySelectorAll('a[href]')].some(a => profileHandle(a) === handle)) return explicit;
    // Search only the small header around the timestamp. Never walk the body.
    let header = permalink.parentElement;
    for (let depth = 0; header && header !== post && depth < 3; depth++, header = header.parentElement) {
      const links = [...header.querySelectorAll('a[href]')].filter((a) => owned(a) && profileHandle(a) === handle && a.textContent.trim());
      const display = links.find((a) => !a.textContent.trim().startsWith('@'));
      const username = links.find((a) => a.textContent.trim().toLowerCase() === '@' + handle);
      if (!display || !username) continue;
      let region = display.parentElement;
      while (region && region !== header && !region.contains(username)) region = region.parentElement;
      if (region && region !== header) return region;
    }
    return null;
  }
  function render() {
    const active =
      settings.enabled &&
      (settings.followers || settings.following || settings.relationship);
    document.querySelectorAll(postSelector).forEach((tweet) => {
      const name = authorRegion(tweet);
      if (!name) {
        [...tweet.querySelectorAll('.xx-account-info')].filter(node => node.closest(postSelector) === tweet).forEach(node => node.remove());
        return;
      }
      let badge = [...tweet.querySelectorAll(".xx-account-info")].find(
        (node) => node.closest(postSelector) === tweet,
      );
      if (!active) {
        badge?.remove();
        return;
      }
      const link = [...name.querySelectorAll("a[href]")].find((a) => profileHandle(a));
      if (!link) {
        badge?.remove();
        return;
      }
      const handle = new URL(link.href, location.href).pathname
        .replaceAll("/", "")
        .toLowerCase();
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "xx-account-info";
      }
      badge.dataset.position = settings.position;
      const anchor = name.matches('[data-testid="User-Name"]') ? name : name.parentElement;
      const host = settings.position === "inline" ? name : anchor?.parentElement;
      if (!host) return;
      if (badge.parentElement !== host) {
        if (settings.position === "inline") host.append(badge);
        else anchor.after(badge);
      }
      const parts = XXI18n.parts(cache.get(handle), settings);
      const key = JSON.stringify([handle, parts, settings.position]);
      if (badge.dataset.render === key) return;
      badge.dataset.render = key;
      badge.replaceChildren();
      for (const [index, part] of parts.entries()) {
        if (index) badge.append(document.createTextNode(" · "));
        const span = document.createElement("span");
        span.textContent = part.text;
        span.title = part.title;
        badge.append(span);
      }
    });
  }
  window.addEventListener("message", (event) => {
    const message = event.data;
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      message?.source !== "xx-passive-v1" ||
      !Number.isSafeInteger(message.epoch) ||
      !Array.isArray(message.users) ||
      message.users.length > 3000
    )
      return;
    if (message.epoch < epoch) return;
    if (message.epoch !== epoch) {
      epoch = message.epoch;
      cache.clear();
    }
    for (const user of message.users) cache.put(user);
    schedule();
  });
  chrome.storage.local.get("settings").then((result) => {
    settings = XXI18n.sanitize(result.settings);
    schedule();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = XXI18n.sanitize(changes.settings.newValue);
      schedule();
    }
  });
  new MutationObserver(schedule).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "id", "data-testid"],
  });
  setInterval(schedule, 30000);
})();

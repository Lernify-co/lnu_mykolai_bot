/* HTTP client for the real backend (server/api.js). Same interface as DemoApi. */
(function () {
  function authHeaders(auth) {
    const h = {};
    if (auth.initData) h.authorization = 'tma ' + auth.initData;
    else if (auth.devUserId) {
      h['x-dev-user-id'] = String(auth.devUserId);
      if (auth.devUsername) h['x-dev-username'] = encodeURIComponent(auth.devUsername);
    }
    return h;
  }

  function create(auth) {
    async function req(method, path, body) {
      const headers = authHeaders(auth);
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `Помилка ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return data;
    }

    return {
      isDemo: false,
      me: () => req('GET', '/api/me'),
      saveProfile: (fullName) => req('POST', '/api/me/profile', { fullName }),
      saveWishlist: (wishlist) => req('PUT', '/api/me/wishlist', { wishlist }),
      markViewed: () => req('POST', '/api/me/viewed', {}),
      thread: (role) => req('GET', `/api/messages/${role}`),
      sendMessage: (role, text) => req('POST', `/api/messages/${role}`, { text }),
      admin: {
        state: () => req('GET', '/api/admin/state'),
        addWhitelist: (text) => req('POST', '/api/admin/whitelist', { text }),
        remove: (id) => req('DELETE', `/api/admin/participants/${id}`),
        draw: (confirm) => req('POST', '/api/admin/draw', { confirm }),
        insert: (id) => req('POST', `/api/admin/chain/${id}`, {}),
        settings: (s) => req('PUT', '/api/admin/settings', s),
        remind: () => req('POST', '/api/admin/remind', {}),
        csvUrl: () => (auth.initData ? `${location.origin}/api/admin/pairs.csv?tma=${encodeURIComponent(auth.initData)}` : null),
        csvBlob: async () => {
          const res = await fetch('/api/admin/pairs.csv', { headers: authHeaders(auth) });
          if (!res.ok) throw new Error('Не вдалося завантажити CSV');
          return res.blob();
        },
      },
    };
  }

  window.Api = {
    create,
    config: () => fetch('/api/config').then((r) => (r.ok ? r.json() : null)),
    devUsers: () => fetch('/api/dev/users').then((r) => r.json()),
  };
})();

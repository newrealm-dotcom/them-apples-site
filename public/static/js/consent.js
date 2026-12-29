// Cookie consent banner (Silktide Consent Manager, same one as Totally Gone Bananas).
// Google Analytics (through Tag Manager) follows the rules in head.ejs: US visitors can opt out, everyone else is asked first.
// Clarity session recordings wait for a yes everywhere.
// In the US there is no pop-up; the cookie icon and the footer's "Cookie settings" open the choices.
(function () {
  const ANALYTICS = /^(_ga|_gid|_gat|_gcl)/, RECORDINGS = /^(_clck|_clsk)/;
  // remove these cookies on this host and its parent domains
  const clearCookies = names => {
    const parts = location.hostname.split('.');
    const domains = [''].concat(parts.map((_, i) => '; domain=.' + parts.slice(i).join('.')).slice(0, -1));
    document.cookie.split(';').map(c => c.split('=')[0].trim()).filter(n => names.test(n))
      .forEach(n => domains.forEach(d => { document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d; }));
  };

  window.silktideConsentManager.init({
    autoShow: window.askConsent,
    backdrop: { show: !/^\/(policy|terms)\/?$/.test(location.pathname) }, // keep the legal pages readable before choosing
    icon: { position: 'bottomLeft' },
    prompt: { position: 'bottomRight' },
    consentTypes: [
      {
        id: 'essential',
        label: 'Essential',
        description: '<p>These cookies are necessary for the website to function properly and cannot be switched off. They help with things like logging in and setting your privacy preferences.</p>',
        required: true
      },
      {
        id: 'analytics',
        label: 'Analytics',
        description: '<p>Google Analytics cookies show us which pages are most popular and how visitors move around the site.</p>',
        required: false,
        defaultValue: window.trackByDefault, // where we have to ask, the box must not be pre-ticked
        gtag: 'analytics_storage',
        onAccept: () => window.loadGtm(),
        onReject: () => {
          clearCookies(ANALYTICS);
          if (window.gtmLoaded) setTimeout(() => location.reload(), 100); // stop scripts already running
        }
      },
      {
        id: 'recordings',
        label: 'Session recordings',
        description: '<p>Microsoft Clarity records clicks, scrolling and mouse movements so we can see where pages are confusing. It stays off unless you turn it on.</p>',
        required: false,
        defaultValue: window.recordingsAllowed, // only true for visitors who already said yes
        onAccept: () => window.loadClarity(),
        onReject: () => {
          clearCookies(RECORDINGS);
          if (window.clarity) setTimeout(() => location.reload(), 100);
        }
      }
    ],
    text: {
      prompt: {
        description: '<p>We use cookies to keep the site working and, if you say yes, to see how people use it so we can make it better. Read our <a href="/policy#cookies">Privacy Policy</a>.</p>',
        acceptAllButtonText: 'Accept all',
        acceptAllButtonAccessibleLabel: 'Accept all cookies',
        rejectNonEssentialButtonText: 'Reject non-essential',
        rejectNonEssentialButtonAccessibleLabel: 'Reject all non-essential cookies',
        preferencesButtonText: 'Preferences',
        preferencesButtonAccessibleLabel: 'Toggle preferences'
      },
      preferences: {
        title: 'Customize your cookie preferences',
        description: '<p>We respect your right to privacy. You can choose not to allow some types of cookies. Your cookie preferences will apply across our website.</p>',
        saveButtonText: 'Save and close',
        saveButtonAccessibleLabel: 'Save your cookie preferences',
        creditLinkText: 'Get this banner for free',
        creditLinkAccessibleLabel: 'Get this banner for free'
      }
    }
  });

  document.querySelectorAll('[data-cookie-settings]').forEach(b => b.addEventListener('click', () => {
    window.silktideConsentManager.getInstance().toggleModal(true);
  }));
})();

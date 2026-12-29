/* Portfolio page: a click on a project row opens its popup (a <dialog>).
   It closes with the X, the Esc key, a click on the dark area around it, or the button inside. */
(function () {
	'use strict';

	var openers = document.querySelectorAll('[data-pf-open]');
	if (!openers.length) return;

	var root = document.documentElement;
	var lastOpener = null;

	function open(dialog, opener) {
		lastOpener = opener;
		if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
		root.classList.add('pf-open');
		dialog.scrollTop = 0;
		var gallery = dialog.querySelector('.pf-modal__gallery');
		if (gallery) gallery.scrollTop = 0;
	}

	function close(dialog) {
		if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
	}

	Array.prototype.forEach.call(openers, function (opener) {
		opener.addEventListener('click', function (event) {
			var dialog = document.getElementById(opener.getAttribute('data-pf-open'));
			if (!dialog) return;
			event.preventDefault();
			open(dialog, opener);
		});
	});

	Array.prototype.forEach.call(document.querySelectorAll('.pf-modal'), function (dialog) {
		dialog.addEventListener('click', function (event) {
			var closer = event.target.closest ? event.target.closest('[data-pf-close]') : null;
			if (closer) {
				// the button inside is also a link to the contact form: let it scroll there
				if (closer.tagName !== 'A') event.preventDefault();
				close(dialog);
			} else if (event.target === dialog) {
				close(dialog); // the dark area around the card
			}
		});

		// runs for every way of closing, the Esc key included
		dialog.addEventListener('close', function () {
			root.classList.remove('pf-open');
			if (lastOpener && !/#kontakt$/.test(window.location.hash)) lastOpener.focus({ preventScroll: true });
		});
	});
})();

/* Blog list: filter by topic and show the articles nine at a time. */
(function () {
	'use strict';
	var items = [].slice.call(document.querySelectorAll('.bl-list .bl-item'));
	if (!items.length) return;
	var chips = [].slice.call(document.querySelectorAll('[data-bl-cat]'));
	var moreWrap = document.querySelector('.bl-more');
	var more = document.querySelector('[data-bl-more]');
	var STEP = 9, shown = STEP, cat = '';
	function render() {
		var n = 0, total = 0;
		items.forEach(function (el) {
			var match = !cat || el.getAttribute('data-cat') === cat;
			if (match) total++;
			el.hidden = !(match && n < shown);
			if (match) n++;
		});
		if (moreWrap) moreWrap.hidden = total <= shown;
	}
	chips.forEach(function (chip) {
		chip.addEventListener('click', function (event) {
			event.preventDefault();
			cat = chip.getAttribute('data-bl-cat');
			shown = STEP;
			chips.forEach(function (c) { c.classList.toggle('is-active', c === chip); });
			render();
		});
	});
	if (more) more.addEventListener('click', function () { shown += STEP; render(); });
	render();
})();

/* Free tools and numbered lists: ROAS calculator, glossary search, page numbers. */
(function () {
	'use strict';

	/* ROAS calculator */
	var calc = document.getElementById('calc');
	if (calc) {
		var el = function (id) { return document.getElementById(id); };
		var val = function (id) { return +el(id).value; };
		var fmt = function (n) { return n.toLocaleString(document.documentElement.lang === 'en' ? 'en' : 'bs', { maximumFractionDigits: 2 }); };
		var inputs = [].slice.call(calc.querySelectorAll('.tl-range input'));
		var run = function () {
			inputs.forEach(function (i) { el(i.id + '-v').textContent = fmt(+i.value) + (i.getAttribute('data-u') || ''); });
			var budget = val('budget'), cpm = val('cpm'), ctr = val('ctr') / 100, cr = val('cr') / 100, aov = val('aov'), margin = val('margin') / 100;
			var imp = budget / cpm * 1000, clicks = imp * ctr, orders = clicks * cr, rev = orders * aov;
			var roas = budget ? rev / budget : 0, profit = rev * margin - budget, be = margin ? 1 / margin : 0;
			el('o-imp').textContent = fmt(Math.round(imp));
			el('o-clk').textContent = fmt(Math.round(clicks));
			el('o-ord').textContent = fmt(Math.round(orders));
			el('o-rev').textContent = fmt(Math.round(rev)) + ' KM';
			el('o-roas').textContent = fmt(roas) + 'x';
			el('o-be').textContent = fmt(be) + 'x';
			el('o-pr').textContent = fmt(Math.round(profit)) + ' KM';
			el('o-pr').classList.toggle('is-loss', profit < 0);
		};
		inputs.forEach(function (i) { i.addEventListener('input', run); });
		run();
	}

	/* glossary search */
	var gloss = document.querySelector('[data-gloss]');
	if (gloss) {
		var search = gloss.querySelector('[data-gl-search]');
		var terms = [].slice.call(gloss.querySelectorAll('.tl-term'));
		var letters = [].slice.call(gloss.querySelectorAll('.tl-letter'));
		var nav = gloss.querySelector('.tl-letters');
		var none = gloss.querySelector('.tl-gloss__none');
		search.addEventListener('input', function () {
			var q = search.value.trim().toLowerCase(), found = 0;
			terms.forEach(function (t) { var hit = !q || t.textContent.toLowerCase().indexOf(q) !== -1; t.hidden = !hit; if (hit) found++; });
			letters.forEach(function (h) {
				var n = h.nextElementSibling, any = false;
				while (n && n.classList.contains('tl-term')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
				h.hidden = !any;
			});
			if (nav) nav.hidden = !!q;
			if (none) none.hidden = found > 0;
		});
	}

	/* numbered pages for a list: <div data-paged="6"> + <nav data-pages> */
	var list = document.querySelector('[data-paged]');
	var pages = document.querySelector('[data-pages]');
	if (list && pages) {
		var per = +list.getAttribute('data-paged') || 6;
		var rows = [].slice.call(list.children);
		var total = Math.ceil(rows.length / per), cur = 1;
		var show = function (n, scroll) {
			cur = Math.max(1, Math.min(total, n));
			rows.forEach(function (r, i) { r.hidden = Math.floor(i / per) + 1 !== cur; });
			var html = '<a class="bl-pages__arrow' + (cur === 1 ? ' is-off' : '') + '" href="#" data-p="' + (cur - 1) + '" aria-label="' + (document.documentElement.lang === 'en' ? 'Previous page' : 'Prethodna stranica') + '">&larr;</a>';
			for (var i = 1; i <= total; i++) html += '<a href="#" data-p="' + i + '"' + (i === cur ? ' class="is-active" aria-current="page"' : '') + '>' + i + '</a>';
			html += '<a class="bl-pages__arrow' + (cur === total ? ' is-off' : '') + '" href="#" data-p="' + (cur + 1) + '" aria-label="' + (document.documentElement.lang === 'en' ? 'Next page' : 'Sljedeća stranica') + '">&rarr;</a>';
			pages.innerHTML = html;
			if (scroll) list.scrollIntoView({ block: 'start' });
		};
		pages.addEventListener('click', function (e) {
			var a = e.target.closest('a[data-p]');
			if (!a) return;
			e.preventDefault();
			show(+a.getAttribute('data-p'), true);
		});
		show(1, false);
	}
})();

/* Contact forms: send to /posalji without leaving the page and show the result. */
(function () {
	'use strict';
	var forms = [].slice.call(document.querySelectorAll('form.sp-form'));
	if (!forms.length || !window.fetch || !window.FormData) return;

	var EN = document.documentElement.lang === 'en';
	var T = EN ? {
		robot: 'Please tick “I\'m not a robot” before sending.', sending: 'Sending your inquiry…', ok: 'Thank you! Your inquiry has been sent.',
		fail: 'Your message was not sent. Please try again.', net: 'Your message was not sent. Call us at +387 62 065 772 or use the e-mail address on the Contact page.'
	} : {
		robot: 'Označite „Nisam robot" prije slanja.', sending: 'Šaljemo vaš upit…', ok: 'Hvala! Vaš upit je poslan.',
		fail: 'Poruka nije poslana. Pokušajte ponovo.', net: 'Poruka nije poslana. Pozovite nas na +387 62 065 772 ili nam pišite na e-mail sa stranice Kontakt.'
	};

	forms.forEach(function (form) {
		var status = form.querySelector('.sp-form__status');
		var button = form.querySelector('button[type="submit"]');
		var say = function (text, kind) {
			if (!status) return;
			status.textContent = text;
			status.className = 'sp-form__status' + (kind ? ' is-' + kind : '');
			status.hidden = !text;
		};

		form.addEventListener('submit', function (event) {
			event.preventDefault();
			if (form.getAttribute('data-sending')) return;
			var data = new FormData(form);
			if (!data.get('g-recaptcha-response')) { say(T.robot, 'error'); return; }
			data.set('stranica', document.title);
			data.set('jezik', EN ? 'en' : 'bs');
			form.setAttribute('data-sending', '1');
			if (button) button.disabled = true;
			say(T.sending, '');

			fetch(form.getAttribute('action'), { method: 'POST', body: new URLSearchParams(data), headers: { 'Accept': 'application/json' } })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (res && res.ok) {
						form.reset();
						say(res.message || T.ok, 'ok');
					} else {
						say((res && res.message) || T.fail, 'error');
					}
				})
				.catch(function () {
					say(T.net, 'error');
				})
				.then(function () {
					form.removeAttribute('data-sending');
					if (button) button.disabled = false;
					if (window.grecaptcha && window.grecaptcha.reset) { try { window.grecaptcha.reset(); } catch (e) {} }
				});
		});
	});
})();

/* Page behaviour: header state on scroll, menu on tablet/phone, cookie notice.
   No animations or hover effects here (not built yet). */
(function () {
	'use strict';

	var root = document.documentElement;
	var body = document.body;
	var header = document.querySelector('.site-header');
	var page = document.querySelector('.page');
	var nav = document.querySelector('.main-nav');
	var toggle = document.querySelector('.nav-toggle');

	/* ---------- header: compact white bar once the page is scrolled ---------- */

	function scrollTop() {
		return window.pageYOffset || root.scrollTop || 0;
	}

	function updateHeader() {
		// inner pages (body.subpage) keep the compact white bar from the very top
		body.classList.toggle('is-scrolled', (scrollTop() > 0 || body.classList.contains('subpage')) && !body.classList.contains('menu-open'));
	}

	window.addEventListener('scroll', updateHeader, { passive: true });
	updateHeader();

	/* ---------- menu on tablet / phone ---------- */

	var narrow = window.matchMedia('(max-width: 950px)');
	var savedScroll = 0;

	// On narrow screens the list lives at the top of the page area (so it scrolls with it);
	// on wide screens it sits in the header.
	function placeNav() {
		if (narrow.matches) {
			if (nav.parentNode !== page) page.insertBefore(nav, page.firstChild);
		} else {
			if (nav.parentNode !== header) header.appendChild(nav);
			if (body.classList.contains('menu-open')) closeMenu(false);
		}
	}

	function openMenu() {
		savedScroll = scrollTop();
		body.classList.add('menu-open');
		body.classList.remove('is-scrolled');
		toggle.classList.add('is-active');
		toggle.setAttribute('aria-expanded', 'true');
		page.scrollTop = 0;
	}

	function closeMenu(restoreScroll) {
		body.classList.remove('menu-open');
		toggle.classList.remove('is-active');
		toggle.setAttribute('aria-expanded', 'false');
		if (restoreScroll !== false) root.scrollTop = savedScroll;
		updateHeader();
	}

	toggle.addEventListener('click', function (event) {
		event.preventDefault();
		if (body.classList.contains('menu-open')) closeMenu(); else openMenu();
	});

	document.addEventListener('keydown', function (event) {
		if (event.key === 'Escape' && body.classList.contains('menu-open')) closeMenu();
	});

	if (narrow.addEventListener) narrow.addEventListener('change', placeNav); else narrow.addListener(placeNav);
	placeNav();

	/* ---------- cookie notice ---------- */

	var STORAGE_KEY = 'cookie-consent';
	var form = document.querySelector('.cookie__form');
	var optional = form ? form.querySelectorAll('input[type="checkbox"]:not(:disabled)') : [];

	function readConsent() {
		try { return JSON.parse(window.localStorage.getItem(STORAGE_KEY)); } catch (error) { return null; }
	}

	function saveConsent() {
		var consent = { necessary: true };
		Array.prototype.forEach.call(optional, function (input) { consent[input.name] = input.checked; });
		try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(consent)); } catch (error) { /* private mode */ }
		root.classList.add('cookie-answered');
		body.classList.remove('cookie-settings');
	}

	function setAll(checked) {
		Array.prototype.forEach.call(optional, function (input) { input.checked = checked; });
	}

	var stored = readConsent();
	if (stored) {
		Array.prototype.forEach.call(optional, function (input) { input.checked = !!stored[input.name]; });
	}

	document.addEventListener('click', function (event) {
		var trigger = event.target.closest ? event.target.closest('[data-cookie]') : null;
		if (!trigger) return;
		event.preventDefault();
		var action = trigger.getAttribute('data-cookie');
		if (action === 'settings') {
			body.classList.toggle('cookie-settings');
		} else if (action === 'accept-all') {
			setAll(true);
			saveConsent();
		} else if (action === 'necessary-only') {
			setAll(false);
			saveConsent();
		}
	});

	if (form) {
		form.addEventListener('submit', function (event) {
			event.preventDefault();
			saveConsent();
		});
	}
})();

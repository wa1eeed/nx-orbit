'use strict';
/* Tenant marketer portal (096): sign in to one business, see only your own
 * link, referrals, commissions and payout state. All data comes from
 * /api/orbit/marketer/* scoped to this tenant; the page never renders
 * customer identity because the API never sends it. */
(function () {
  var root = document.getElementById('mp');
  var slug = root.dataset.tenant;
  var business = root.dataset.business;
  var logo = root.dataset.logo;
  var en = root.dataset.lang === 'en';
  var T = en ? {
    portal: 'Marketer portal', loading: 'Loading…', signIn: 'Sign in',
    email: 'Email', password: 'Password', forgot: 'Forgot your password?',
    back: 'Back to sign in', sendReset: 'Send reset link',
    setPassword: 'Set your password', newPassword: 'New password (10+ characters)',
    savePassword: 'Save password', savedSignIn: 'Password saved. You can sign in now.',
    savedWait: 'Password saved. You can sign in once the business approves your application.',
    mfaTitle: 'Two-factor code', mfaHint: 'Enter the 6-digit code from your authenticator app, or a recovery code.',
    code: 'Code', verify: 'Verify', signOut: 'Sign out',
    hello: 'Hello', yourLink: 'Your referral link', copy: 'Copy', copied: 'Copied',
    codeLabel: 'Your code',
    clicks: 'Link clicks (90 days)', visitors: 'unique visitors',
    referrals: 'Referrals', successful: 'successful', inProgress: 'in progress',
    available: 'Available to withdraw', payable: 'payable', paidOut: 'Paid out',
    pending: 'Pending commissions',
    referralsT: 'My referrals', commissionsT: 'My commissions',
    walletT: 'Payouts', linksT: 'My tracking links', accountT: 'Account & security',
    ref: 'Reference', interest: 'Interest', status: 'Status', order: 'Order total',
    commission: 'Commission', date: 'Date', amount: 'Amount', rate: 'Rate',
    noReferrals: 'No referrals yet. Share your link to get started.',
    noCommissions: 'No commissions yet. A commission is earned only on a confirmed, collected payment.',
    noLinks: 'No tracking links yet.',
    linkName: 'Name', linkUrl: 'Link', destination: 'Destination', linkClicks: 'Clicks',
    beneficiary: 'Beneficiary name', bank: 'Bank name', iban: 'IBAN',
    saveDetails: 'Save payout details', detailsSaved: 'Payout details saved.',
    currentDetails: 'Current payout details',
    requestWithdrawal: 'Request withdrawal', cancelWithdrawal: 'Cancel request',
    withdrawals: 'Withdrawal requests', minWithdrawal: 'Minimum withdrawal',
    blockers: { withdrawals_disabled: 'Withdrawals are currently disabled by the business.',
      account_not_active: 'Your account must be active to request a withdrawal.',
      payout_details_missing: 'Add your payout bank details first.',
      below_minimum: 'Your available balance is below the minimum withdrawal.' },
    currentPassword: 'Current password', changePassword: 'Change password',
    passwordChanged: 'Password changed. Other sessions were signed out.',
    mfa: 'Two-factor authentication', mfaOn: 'On', mfaOff: 'Off',
    mfaSetup: 'Turn on', mfaEnable: 'Confirm and turn on',
    mfaDisable: 'Turn off', mfaNewCodes: 'New recovery codes',
    mfaScan: 'Scan this code with your authenticator app, then enter the 6-digit code.',
    recoveryCodes: 'Save these recovery codes somewhere safe. Each works once.',
    recoveryLeft: 'recovery codes left',
    programPage: 'Affiliate program page', storefront: 'Business page',
    termsNote: 'The program terms were updated; the business may ask you to accept the new version.',
    genericError: 'Something went wrong. Try again.',
    sar: 'SAR',
  } : {
    portal: 'بوابة المسوق', loading: 'جار التحميل…', signIn: 'دخول',
    email: 'البريد الإلكتروني', password: 'كلمة المرور', forgot: 'نسيت كلمة المرور؟',
    back: 'عودة إلى الدخول', sendReset: 'إرسال رابط إعادة التعيين',
    setPassword: 'تعيين كلمة المرور', newPassword: 'كلمة المرور الجديدة (١٠ أحرف فأكثر)',
    savePassword: 'حفظ كلمة المرور', savedSignIn: 'حُفظت كلمة المرور. يمكنك الدخول الآن.',
    savedWait: 'حُفظت كلمة المرور. يمكنك الدخول بعد اعتماد المنشأة لطلبك.',
    mfaTitle: 'رمز التحقق بخطوتين', mfaHint: 'أدخل الرمز المكوّن من ٦ أرقام من تطبيق المصادقة، أو رمز استرداد.',
    code: 'الرمز', verify: 'تحقق', signOut: 'خروج',
    hello: 'مرحبًا', yourLink: 'رابطك التسويقي', copy: 'نسخ', copied: 'نُسخ',
    codeLabel: 'كودك',
    clicks: 'نقرات رابطك (٩٠ يومًا)', visitors: 'زائر فريد',
    referrals: 'الإحالات', successful: 'ناجحة', inProgress: 'قيد المتابعة',
    available: 'متاح للسحب', payable: 'مستحق الصرف', paidOut: 'صُرف لك',
    pending: 'عمولات معلّقة',
    referralsT: 'إحالاتي', commissionsT: 'عمولاتي',
    walletT: 'الصرف والسحب', linksT: 'روابط التتبع الخاصة بي', accountT: 'الحساب والأمان',
    ref: 'المرجع', interest: 'الاهتمام', status: 'الحالة', order: 'قيمة الطلب',
    commission: 'العمولة', date: 'التاريخ', amount: 'المبلغ', rate: 'النسبة',
    noReferrals: 'لا إحالات بعد. شارك رابطك لتبدأ.',
    noCommissions: 'لا عمولات بعد. تُحتسب العمولة على الدفع المؤكد المحصّل فقط.',
    noLinks: 'لا روابط تتبع بعد.',
    linkName: 'الاسم', linkUrl: 'الرابط', destination: 'الوجهة', linkClicks: 'النقرات',
    beneficiary: 'اسم المستفيد', bank: 'اسم البنك', iban: 'الآيبان',
    saveDetails: 'حفظ بيانات الصرف', detailsSaved: 'حُفظت بيانات الصرف.',
    currentDetails: 'بيانات الصرف الحالية',
    requestWithdrawal: 'طلب سحب', cancelWithdrawal: 'إلغاء الطلب',
    withdrawals: 'طلبات السحب', minWithdrawal: 'الحد الأدنى للسحب',
    blockers: { withdrawals_disabled: 'السحب متوقف حاليًا من المنشأة.',
      account_not_active: 'يلزم أن يكون حسابك نشطًا لطلب السحب.',
      payout_details_missing: 'أضف بيانات حسابك البنكي أولًا.',
      below_minimum: 'رصيدك المتاح أقل من الحد الأدنى للسحب.' },
    currentPassword: 'كلمة المرور الحالية', changePassword: 'تغيير كلمة المرور',
    passwordChanged: 'تغيّرت كلمة المرور وسُجّل خروج الجلسات الأخرى.',
    mfa: 'التحقق بخطوتين', mfaOn: 'مفعّل', mfaOff: 'متوقف',
    mfaSetup: 'تفعيل', mfaEnable: 'تأكيد وتفعيل',
    mfaDisable: 'إيقاف', mfaNewCodes: 'رموز استرداد جديدة',
    mfaScan: 'امسح الرمز بتطبيق المصادقة ثم أدخل الرمز المكوّن من ٦ أرقام.',
    recoveryCodes: 'احفظ رموز الاسترداد في مكان آمن. كل رمز يعمل مرة واحدة.',
    recoveryLeft: 'رمز استرداد متبقٍ',
    programPage: 'صفحة برنامج التسويق بالعمولة', storefront: 'صفحة المنشأة',
    termsNote: 'حُدّثت شروط البرنامج؛ قد تطلب منك المنشأة قبول الإصدار الجديد.',
    genericError: 'حدث خطأ. حاول مرة أخرى.',
    sar: 'ر.س',
  };
  var STATUS = en ? {
    pending: 'Pending', approved: 'Approved', paid: 'Paid', rejected: 'Rejected',
    payable: 'Payable', under_review: 'Under review', interested_lead: 'Interested lead',
    qualified: 'Qualified', in_progress: 'In progress', awaiting_payment: 'Awaiting payment',
    successful: 'Successful', cancelled: 'Cancelled', active: 'Active',
    paused: 'Paused', archived: 'Archived', reversed: 'Reversed', adjusted: 'Adjusted',
  } : {
    pending: 'معلّقة', approved: 'معتمدة', paid: 'مدفوعة', rejected: 'مرفوضة',
    payable: 'مستحقة الصرف', under_review: 'قيد المراجعة', interested_lead: 'عميل مهتم',
    qualified: 'مؤهلة', in_progress: 'قيد التنفيذ', awaiting_payment: 'بانتظار الدفع',
    successful: 'ناجحة', cancelled: 'ملغاة', active: 'نشط',
    paused: 'متوقف', archived: 'مؤرشف', reversed: 'معكوسة', adjusted: 'معدّلة',
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function money(v, cur) {
    var n = Number(v || 0);
    return n.toLocaleString(en ? 'en-US' : 'ar-SA',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      + ' ' + (cur && cur !== 'SAR' ? cur : T.sar);
  }
  function date(v) {
    if (!v) return '—';
    var d = new Date(v);
    return isNaN(d) ? String(v).slice(0, 10)
      : d.toLocaleDateString(en ? 'en-GB' : 'ar-SA', { dateStyle: 'medium' });
  }
  function chip(status) {
    var good = ['approved', 'paid', 'payable', 'successful', 'active'].indexOf(status) >= 0;
    var bad = ['rejected', 'cancelled', 'reversed'].indexOf(status) >= 0;
    var warn = ['pending', 'awaiting_payment', 'under_review'].indexOf(status) >= 0;
    return el('span', 'mp-chip' + (good ? ' good' : bad ? ' bad' : warn ? ' warn' : ''),
      STATUS[status] || status || '—');
  }
  function api(method, path, body) {
    return fetch('/api/orbit/marketer/' + path
      + (path.indexOf('?') >= 0 ? '&' : '?') + 'tenant=' + encodeURIComponent(slug), {
      method: method, credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || T.genericError);
          e.status = r.status; e.code = j.code; e.body = j;
          throw e;
        }
        return j;
      });
    });
  }
  function header(signedIn) {
    var head = el('div', 'mp-head');
    if (logo) {
      var img = el('img'); img.src = logo; img.alt = ''; head.appendChild(img);
    }
    var biz = el('a', 'mp-biz', business);
    biz.href = '/' + slug + '/';
    head.appendChild(biz);
    head.appendChild(el('span', 'mp-tag', T.portal));
    head.appendChild(el('span', 'mp-spacer'));
    var lang = el('a', null, en ? 'العربية' : 'English');
    lang.href = '/' + slug + '/affiliate/portal' + (en ? '' : '/en');
    head.appendChild(lang);
    if (signedIn) {
      var out = el('button', 'mp-btn secondary small', T.signOut);
      out.type = 'button';
      out.addEventListener('click', function () {
        api('POST', 'logout').catch(function () {}).then(function () { viewLogin(); });
      });
      head.appendChild(out);
    }
    return head;
  }
  function wrap(signedIn) {
    root.textContent = '';
    var w = el('div', 'mp-wrap');
    w.appendChild(header(signedIn));
    root.appendChild(w);
    return w;
  }
  function field(label, input) {
    var f = el('div', 'mp-field');
    var l = el('label', null, label);
    if (input.id) l.htmlFor = input.id;
    f.appendChild(l); f.appendChild(input);
    return f;
  }
  function input(type, id, attrs) {
    var i = el('input'); i.type = type; if (id) i.id = id;
    Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    return i;
  }
  function message(box, text, ok) {
    box.textContent = '';
    if (text) box.appendChild(el('div', ok ? 'mp-ok' : 'mp-err', text));
  }

  function viewLogin(note) {
    var w = wrap(false);
    var card = el('div', 'mp-card mp-login');
    card.appendChild(el('h1', null, T.portal));
    card.appendChild(el('p', 'mp-muted', business));
    var box = el('div'); card.appendChild(box);
    if (note) message(box, note, true);
    var email = input('email', 'mp-email',
      { required: '', autocomplete: 'username', dir: 'ltr', maxlength: '160' });
    var password = input('password', 'mp-password',
      { required: '', autocomplete: 'current-password', dir: 'ltr', maxlength: '72' });
    card.appendChild(field(T.email, email));
    card.appendChild(field(T.password, password));
    var btn = el('button', 'mp-btn', T.signIn); btn.type = 'button';
    var forgot = el('button', 'mp-btn secondary', T.forgot); forgot.type = 'button';
    var row = el('div', 'mp-row'); row.appendChild(btn); row.appendChild(forgot);
    card.appendChild(row);
    btn.addEventListener('click', function () {
      btn.disabled = true;
      api('POST', 'login', { email: email.value, password: password.value })
        .then(function (j) {
          if (j.mfa_required) viewMfa();
          else viewDashboard(j);
        })
        .catch(function (e) { message(box, e.message); })
        .then(function () { btn.disabled = false; });
    });
    password.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') btn.click();
    });
    forgot.addEventListener('click', function () { viewForgot(email.value); });
    w.appendChild(card);
  }
  function viewForgot(prefill) {
    var w = wrap(false);
    var card = el('div', 'mp-card mp-login');
    card.appendChild(el('h1', null, T.forgot));
    var box = el('div'); card.appendChild(box);
    var email = input('email', 'mp-email',
      { required: '', autocomplete: 'username', dir: 'ltr', maxlength: '160' });
    email.value = prefill || '';
    card.appendChild(field(T.email, email));
    var btn = el('button', 'mp-btn', T.sendReset); btn.type = 'button';
    var back = el('button', 'mp-btn secondary', T.back); back.type = 'button';
    var row = el('div', 'mp-row'); row.appendChild(btn); row.appendChild(back);
    card.appendChild(row);
    btn.addEventListener('click', function () {
      btn.disabled = true;
      api('POST', 'forgot', { email: email.value })
        .then(function (j) { message(box, j.note_ar || '', true); })
        .catch(function (e) { message(box, e.message); })
        .then(function () { btn.disabled = false; });
    });
    back.addEventListener('click', function () { viewLogin(); });
    w.appendChild(card);
  }
  function viewSetPassword(token) {
    var w = wrap(false);
    var card = el('div', 'mp-card mp-login');
    card.appendChild(el('h1', null, T.setPassword));
    card.appendChild(el('p', 'mp-muted', business));
    var box = el('div'); card.appendChild(box);
    var password = input('password', 'mp-new-password',
      { required: '', autocomplete: 'new-password', dir: 'ltr',
        minlength: '10', maxlength: '72' });
    card.appendChild(field(T.newPassword, password));
    var btn = el('button', 'mp-btn', T.savePassword); btn.type = 'button';
    card.appendChild(btn);
    btn.addEventListener('click', function () {
      btn.disabled = true;
      api('POST', 'set-password', { token: token, password: password.value })
        .then(function (j) {
          history.replaceState(null, '', location.pathname);
          viewLogin(j.can_sign_in ? T.savedSignIn : T.savedWait);
        })
        .catch(function (e) { message(box, e.message); })
        .then(function () { btn.disabled = false; });
    });
    w.appendChild(card);
  }
  function viewMfa() {
    var w = wrap(false);
    var card = el('div', 'mp-card mp-login');
    card.appendChild(el('h1', null, T.mfaTitle));
    card.appendChild(el('p', 'mp-muted', T.mfaHint));
    var box = el('div'); card.appendChild(box);
    var code = input('text', 'mp-code',
      { required: '', autocomplete: 'one-time-code', dir: 'ltr', maxlength: '20' });
    card.appendChild(field(T.code, code));
    var btn = el('button', 'mp-btn', T.verify); btn.type = 'button';
    card.appendChild(btn);
    btn.addEventListener('click', function () {
      btn.disabled = true;
      api('POST', 'mfa', { code: code.value })
        .then(function (j) { viewDashboard(j); })
        .catch(function (e) { message(box, e.message); })
        .then(function () { btn.disabled = false; });
    });
    code.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') btn.click();
    });
    w.appendChild(card);
  }

  function table(headers, rows, emptyText) {
    if (!rows.length) return el('p', 'mp-muted', emptyText);
    var wrapT = el('div', 'mp-tablewrap');
    var t = el('table', 'mp-table');
    var thead = el('thead'); var tr = el('tr');
    headers.forEach(function (h) { tr.appendChild(el('th', null, h)); });
    thead.appendChild(tr); t.appendChild(thead);
    var tbody = el('tbody');
    rows.forEach(function (cells) {
      var r = el('tr');
      cells.forEach(function (c) {
        var td = el('td');
        if (c && c.nodeType) td.appendChild(c);
        else td.textContent = c == null ? '—' : String(c);
        r.appendChild(td);
      });
      tbody.appendChild(r);
    });
    t.appendChild(tbody); wrapT.appendChild(t);
    return wrapT;
  }
  function card(title) {
    var c = el('section', 'mp-card');
    c.appendChild(el('h2', null, title));
    return c;
  }
  function kpi(title, value, foot) {
    var k = el('div', 'mp-kpi');
    k.appendChild(el('div', 'mp-kpi-t', title));
    k.appendChild(el('div', 'mp-kpi-v', value));
    if (foot) k.appendChild(el('div', 'mp-kpi-f', foot));
    return k;
  }

  function viewDashboard(data) {
    var w = wrap(true);
    var m = data.marketer; var st = data.stats; var wallet = data.wallet || {};
    var earn = wallet.earnings || {};
    var hero = el('section', 'mp-hero');
    hero.appendChild(el('h1', null, T.hello + '، ' + m.name));
    hero.appendChild(el('p', 'mp-muted',
      business + ' · ' + T.codeLabel + ': ' + (m.code || '—')));
    if (m.link) {
      hero.appendChild(el('p', 'mp-muted', T.yourLink));
      var lb = el('div', 'mp-linkbox');
      var linkInput = input('text', null, { readonly: '', dir: 'ltr' });
      linkInput.value = m.link;
      var copyBtn = el('button', 'mp-btn secondary', T.copy); copyBtn.type = 'button';
      copyBtn.addEventListener('click', function () {
        linkInput.select();
        var done = function () { copyBtn.textContent = T.copied; };
        if (navigator.clipboard) navigator.clipboard.writeText(m.link).then(done, done);
        else { document.execCommand('copy'); done(); }
      });
      lb.appendChild(linkInput); lb.appendChild(copyBtn);
      hero.appendChild(lb);
    }
    w.appendChild(hero);
    if (m.needs_terms) {
      var note = el('div', 'mp-err', T.termsNote);
      w.appendChild(note);
    }
    var kpis = el('div', 'mp-kpis');
    kpis.appendChild(kpi(T.clicks, String(st.clicks),
      st.unique_visitors + ' ' + T.visitors));
    kpis.appendChild(kpi(T.referrals, String(st.referrals_total),
      st.successful_referrals + ' ' + T.successful + ' · '
      + st.referrals_in_progress + ' ' + T.inProgress));
    kpis.appendChild(kpi(T.available, money(earn.available, wallet.currency),
      T.payable + ': ' + money(earn.payable, wallet.currency)));
    kpis.appendChild(kpi(T.paidOut, money(earn.paid, wallet.currency),
      T.pending + ': ' + money(earn.pending, wallet.currency)));
    w.appendChild(kpis);

    var refs = card(T.referralsT);
    refs.appendChild(table(
      [T.ref, T.interest, T.status, T.order, T.commission, T.date],
      data.referrals.map(function (r) {
        return [r.reference, r.interest || '—',
          chip(r.status === 'pending' ? r.stage : r.status),
          money(r.order_total), money(r.commission_amount), date(r.created_at)];
      }), T.noReferrals));
    w.appendChild(refs);

    var coms = card(T.commissionsT);
    coms.appendChild(table(
      [T.ref, T.amount, T.rate, T.status, T.date],
      data.commissions.map(function (c) {
        return [c.ref, money(c.amount, c.currency),
          c.rate != null ? c.rate + '%' : '—',
          chip(c.display_status || c.status), date(c.created_at)];
      }), T.noCommissions));
    w.appendChild(coms);

    w.appendChild(walletCard(data));
    if (data.links && data.links.length) {
      var lnks = card(T.linksT);
      lnks.appendChild(table(
        [T.linkName, T.linkUrl, T.destination, T.linkClicks, T.status],
        data.links.map(function (l) {
          var a = el('a', 'mp-mono', l.url); a.href = l.url;
          a.target = '_blank'; a.rel = 'noopener';
          return [l.name, a, l.destination, String(l.clicks), chip(l.status)];
        }), T.noLinks));
      w.appendChild(lnks);
    }
    w.appendChild(accountCard(data));
    var foot = el('p', 'mp-foot');
    var prog = el('a', null, T.programPage);
    prog.href = '/' + slug + '/affiliate' + (en ? '/en' : '');
    foot.appendChild(prog);
    foot.appendChild(document.createTextNode(' · '));
    var store = el('a', null, T.storefront);
    store.href = '/' + slug + '/';
    foot.appendChild(store);
    w.appendChild(foot);
  }

  function walletCard(data) {
    var wallet = data.wallet || {};
    var c = card(T.walletT);
    var box = el('div'); c.appendChild(box);
    var details = wallet.payout_details;
    if (details) {
      c.appendChild(el('p', 'mp-muted', T.currentDetails + ': '
        + details.beneficiary_name + ' · ' + details.bank_name + ' · '
        + (details.iban_masked || '')));
    }
    var beneficiary = input('text', 'mp-beneficiary', { maxlength: '160' });
    var bank = input('text', 'mp-bank', { maxlength: '120' });
    var iban = input('text', 'mp-iban', { maxlength: '40', dir: 'ltr' });
    if (details) { beneficiary.value = details.beneficiary_name; bank.value = details.bank_name; }
    var grid = el('div', 'mp-grid2');
    grid.appendChild(field(T.beneficiary, beneficiary));
    grid.appendChild(field(T.bank, bank));
    c.appendChild(grid);
    c.appendChild(field(T.iban, iban));
    var save = el('button', 'mp-btn secondary', T.saveDetails); save.type = 'button';
    save.addEventListener('click', function () {
      save.disabled = true;
      api('PUT', 'payout-details', { beneficiary_name: beneficiary.value,
        bank_name: bank.value, iban: iban.value })
        .then(function () { message(box, T.detailsSaved, true); refresh(); })
        .catch(function (e) { message(box, e.message); })
        .then(function () { save.disabled = false; });
    });
    c.appendChild(save);
    c.appendChild(el('p', 'mp-muted',
      T.minWithdrawal + ': ' + money(wallet.min_withdrawal, wallet.currency)));
    (wallet.withdraw_blockers || []).forEach(function (b) {
      if (T.blockers[b]) c.appendChild(el('p', 'mp-muted', T.blockers[b]));
    });
    var wd = el('button', 'mp-btn', T.requestWithdrawal); wd.type = 'button';
    wd.disabled = !wallet.can_withdraw;
    wd.addEventListener('click', function () {
      wd.disabled = true;
      api('POST', 'withdrawals', {})
        .then(function () { refresh(); })
        .catch(function (e) { message(box, e.message); wd.disabled = false; });
    });
    c.appendChild(wd);
    var reqs = wallet.withdrawal_requests || [];
    if (reqs.length) {
      c.appendChild(el('h2', null, T.withdrawals));
      c.appendChild(table([T.ref, T.amount, T.status, T.date, ''],
        reqs.map(function (r) {
          var action = '';
          if (r.status === 'pending') {
            action = el('button', 'mp-btn secondary small', T.cancelWithdrawal);
            action.type = 'button';
            action.addEventListener('click', function () {
              action.disabled = true;
              api('POST', 'withdrawals/' + r.id + '/cancel', {})
                .then(function () { refresh(); })
                .catch(function (e) { message(box, e.message); action.disabled = false; });
            });
          }
          return [r.ref, money(r.amount, r.currency), chip(r.status),
            date(r.requested_at), action];
        }), ''));
    }
    return c;
  }

  function accountCard(data) {
    var c = card(T.accountT);
    var box = el('div'); c.appendChild(box);
    var current = input('password', 'mp-current-password',
      { autocomplete: 'current-password', dir: 'ltr', maxlength: '72' });
    var next = input('password', 'mp-next-password',
      { autocomplete: 'new-password', dir: 'ltr', minlength: '10', maxlength: '72' });
    var grid = el('div', 'mp-grid2');
    grid.appendChild(field(T.currentPassword, current));
    grid.appendChild(field(T.newPassword, next));
    c.appendChild(grid);
    var change = el('button', 'mp-btn secondary', T.changePassword);
    change.type = 'button';
    change.addEventListener('click', function () {
      change.disabled = true;
      api('POST', 'password', { current_password: current.value,
        new_password: next.value })
        .then(function () {
          current.value = ''; next.value = '';
          message(box, T.passwordChanged, true);
        })
        .catch(function (e) { message(box, e.message); })
        .then(function () { change.disabled = false; });
    });
    c.appendChild(change);

    var mfaBox = el('div');
    c.appendChild(el('h2', null, T.mfa + ': '
      + (data.marketer.mfa_enabled ? T.mfaOn : T.mfaOff)));
    c.appendChild(mfaBox);
    function showCodes(codes) {
      mfaBox.textContent = '';
      mfaBox.appendChild(el('p', 'mp-muted', T.recoveryCodes));
      mfaBox.appendChild(el('div', 'mp-codes', codes.join('\n')));
    }
    if (!data.marketer.mfa_enabled) {
      var setup = el('button', 'mp-btn secondary', T.mfaSetup); setup.type = 'button';
      setup.addEventListener('click', function () {
        setup.disabled = true;
        api('POST', 'mfa/setup', {}).then(function (j) {
          mfaBox.textContent = '';
          mfaBox.appendChild(el('p', 'mp-muted', T.mfaScan));
          var img = el('img', 'mp-qr'); img.src = j.qr; img.alt = '';
          mfaBox.appendChild(img);
          mfaBox.appendChild(el('p', 'mp-mono', j.secret));
          var code = input('text', 'mp-mfa-code',
            { autocomplete: 'one-time-code', dir: 'ltr', maxlength: '10' });
          mfaBox.appendChild(field(T.code, code));
          var enable = el('button', 'mp-btn', T.mfaEnable); enable.type = 'button';
          enable.addEventListener('click', function () {
            enable.disabled = true;
            api('POST', 'mfa/enable', { code: code.value })
              .then(function (r) { showCodes(r.recovery_codes); })
              .catch(function (e) { message(box, e.message); })
              .then(function () { enable.disabled = false; });
          });
          mfaBox.appendChild(enable);
        }).catch(function (e) { message(box, e.message); })
          .then(function () { setup.disabled = false; });
      });
      mfaBox.appendChild(setup);
    } else {
      api('GET', 'mfa').then(function (j) {
        mfaBox.appendChild(el('p', 'mp-muted',
          j.recovery_codes_left + ' ' + T.recoveryLeft));
      }).catch(function () {});
      var pw = input('password', 'mp-mfa-password',
        { autocomplete: 'current-password', dir: 'ltr', maxlength: '72' });
      var code2 = input('text', 'mp-mfa-code2',
        { autocomplete: 'one-time-code', dir: 'ltr', maxlength: '10' });
      var grid2 = el('div', 'mp-grid2');
      grid2.appendChild(field(T.password, pw));
      grid2.appendChild(field(T.code, code2));
      mfaBox.appendChild(grid2);
      var row = el('div', 'mp-row');
      var disable = el('button', 'mp-btn secondary', T.mfaDisable);
      disable.type = 'button';
      disable.addEventListener('click', function () {
        disable.disabled = true;
        api('POST', 'mfa/disable', { password: pw.value, code: code2.value })
          .then(function () { refresh(); })
          .catch(function (e) { message(box, e.message); })
          .then(function () { disable.disabled = false; });
      });
      var regen = el('button', 'mp-btn secondary', T.mfaNewCodes);
      regen.type = 'button';
      regen.addEventListener('click', function () {
        regen.disabled = true;
        api('POST', 'mfa/recovery-codes', { password: pw.value, code: code2.value })
          .then(function (r) { showCodes(r.recovery_codes); })
          .catch(function (e) { message(box, e.message); })
          .then(function () { regen.disabled = false; });
      });
      row.appendChild(disable); row.appendChild(regen);
      mfaBox.appendChild(row);
    }
    return c;
  }

  function refresh() {
    return api('GET', 'me').then(viewDashboard)
      .catch(function () { viewLogin(); });
  }
  var params = new URLSearchParams(location.search);
  var token = params.get('set_password');
  if (token) viewSetPassword(token);
  else api('GET', 'session').then(function (j) {
    if (j.authenticated) refresh(); else viewLogin();
  }).catch(function () { viewLogin(); });
})();

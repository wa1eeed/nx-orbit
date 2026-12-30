'use strict';
/* Booking completion static parity (097): the admin and tenant booking
 * pages carry the same tabs, buttons and Arabic explanations; the public
 * booking page carries branch choice and the disabled-payment state. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const admin = fs.readFileSync(path.join(root, 'backend/src/admin/public/admin.js'), 'utf8');
const tenant = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const storefront = fs.readFileSync(path.join(root, 'frontend/app.js'), 'utf8');

const LABELS = ['الحجوزات', 'خدمات الحجز', 'الفروع', 'السياسة والتذكير',
  'إضافة خدمة حجز أو تعديلها', 'حفظ خدمة الحجز', 'إضافة فرع أو تعديله', 'حفظ الفرع',
  'سياسة الإلغاء والاسترداد', 'حفظ السياسة والتذكير', 'طريقة الدفع عند الحجز',
  'عربون عند الحجز', 'حجز بطاقة (تفويض فقط)', 'نسبة العربون', 'مبلغ حجز البطاقة',
  'الفروع التي تقدم هذه الخدمة', 'مهلة الاسترداد قبل الموعد',
  'نسبة الاسترداد داخل المهلة', 'نسبة الاسترداد خارج المهلة',
  'تذكير واتساب (تكامل المنشأة)', 'رقم الهاتف التعريفي عند Meta',
  'اسم قالب الرسالة المعتمد', 'تحصيل الحجز', 'إلغاء حجز البطاقة',
  'استرداد حسب السياسة', 'إرسال تذكير الآن', 'كل الفروع',
  'الدفع والعربون وحجز البطاقة والاسترداد معطلة',
  'مفاتيح Tap الخاصة بالمنشأة غير مهيأة', 'تذكير واتساب معطل',
  'لا يُرسل شيء من رقم المنصة'];

test('admin and tenant booking pages: same tabs, buttons and explanations', () => {
  for (const label of LABELS) {
    assert.ok(admin.includes(label), `admin missing: ${label}`);
    assert.ok(tenant.includes(label), `tenant missing: ${label}`);
  }
  for (const tab of ['bookings', 'services', 'branches', 'policy']) {
    assert.ok(admin.includes(`tabChip('${tab}'`), `admin tab ${tab}`);
    assert.ok(tenant.includes(`tabChip('${tab}'`), `tenant tab ${tab}`);
  }
  // Same endpoints, only the API base differs.
  for (const ep of ['booking-page', 'booking-services', 'booking-branches',
    'booking-settings', 'capture-hold', 'void-hold', 'refund', 'remind']) {
    assert.ok(admin.includes(ep), `admin endpoint ${ep}`);
    assert.ok(tenant.includes(ep), `tenant endpoint ${ep}`);
  }
  assert.ok(!tenant.includes('مؤجلة بقرار المالك'), 'deferred note removed');
});

test('public booking page: branch choice, policy, disabled paid booking', () => {
  for (const s of ['pickBranch', 'branch_id', 'payDisabled', 'refundPolicy',
    'reminderWhatsapp', 'holdFailed', 'payDeposit', 'payHold']) {
    assert.ok(storefront.includes(s), `storefront missing ${s}`);
  }
  assert.ok(storefront.includes("disabled aria-disabled"),
    'paid booking submit disabled when Tap unconfigured');
});

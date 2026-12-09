const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { readFile, mkdir } = require('node:fs/promises');
const path = require('node:path');

const assets = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/api.js': ['api.js', 'application/javascript'],
  '/app.jsx': ['app.jsx', 'text/jsx']
};

async function verifyUi({ frontend, baseUrl, passwords, online = false }) {
  const { chromium } = require(process.env.EX3_PLAYWRIGHT_CORE);
  const folder = process.env.EX3_EVIDENCE_DIRECTORY;
  if (folder) await mkdir(folder, { recursive: true });

  let server;
  if (!online) {
    server = createServer(async (req, res) => {
      if (req.url === '/config.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(`window.RBAC_API_BASE = ${JSON.stringify(baseUrl)};`);
      } else if (Object.hasOwn(assets, req.url)) {
        const [name, type] = assets[req.url];
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
        res.end(await readFile(path.join(__dirname, '../../frontend', name)));
      } else {
        res.writeHead(404).end();
      }
    }).listen(Number(new URL(frontend).port), '127.0.0.1');
    await once(server, 'listening');
  }

  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.EX3_CHROME_EXE, headless: true });
    const screenshot = async (page, name) => {
      if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`), fullPage: true });
    };
    const start = async (options = {}) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 930 }, ...options });
      page.setDefaultTimeout(15000);
      await page.goto(frontend);
      await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor();
      return page;
    };
    const login = async (page, key, password = passwords[`${key}Password`], heading = 'Người dùng') => {
      await page.getByLabel('Email', { exact: true }).fill(`gv.${key}@example.test`);
      await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      if (heading) await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    };

    const admin = await start();
    const invalidResponse = admin.waitForResponse((response) => response.url().endsWith('/auth/tokens') && response.status() === 401);
    await login(admin, 'admin', 'Incorrect@1', null);
    await invalidResponse;
    await admin.getByText('Email hoặc mật khẩu không đúng.').waitFor();
    await screenshot(admin, 'S03-dang-nhap-sai');
    await login(admin, 'admin');
    await admin.getByRole('row', { name: /gv\.admin@example\.test/ }).waitFor();
    await screenshot(admin, 'S04-super-admin');
    await admin.getByRole('searchbox', { name: 'Tìm người dùng' }).fill('nguyen');
    await admin.getByRole('row', { name: /Nguyen Anh/ }).waitFor();
    await admin.waitForFunction(() => document.querySelectorAll('tbody tr').length === 3);
    await screenshot(admin, 'S07-tim-kiem');

    await admin.getByRole('button', { name: '+ Thêm người dùng', exact: true }).click();
    let dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await dialog.getByText('Email không đúng định dạng.').waitFor();
    await dialog.getByText(/Tối thiểu 8 ký tự/).waitFor();
    await screenshot(admin, 'S08a-validation');
    await dialog.locator('[name="email"]').fill('gv.member@example.test');
    await dialog.locator('[name="fullName"]').fill('Trùng tài khoản');
    await dialog.locator('[name="password"]').fill('Fixture@2026');
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await dialog.getByText('Email đã tồn tại.').waitFor();
    await screenshot(admin, 'S08b-trung-email');
    await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();

    await admin.getByRole('button', { name: 'Vai trò', exact: true }).first().click();
    const helperRow = admin.getByRole('row', { name: /tro-giang/ });
    await helperRow.getByRole('button', { name: 'Sửa', exact: true }).click();
    dialog = admin.getByRole('dialog');
    await dialog.getByRole('group', { name: 'users', exact: true }).waitFor();
    await screenshot(admin, 'S10-sua-vai-tro');
    await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();
    await helperRow.getByRole('button', { name: 'Xóa', exact: true }).click();
    await dialog.getByRole('button', { name: 'Xóa', exact: true }).click();
    await dialog.getByText('Vai trò đang được gán cho người dùng.').waitFor();
    await screenshot(admin, 'S11-vai-tro-dang-dung');
    await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();

    const manager = await start();
    await login(manager, 'manager');
    const managerRow = manager.getByRole('row', { name: /gv\.manager@example\.test/ });
    await managerRow.waitFor();
    assert.equal(await managerRow.getByRole('button', { name: 'Khóa', exact: true }).isDisabled(), true);
    assert.equal(await manager.getByRole('button', { name: 'Xóa', exact: true }).count(), 0);
    await screenshot(manager, 'S05-user-manager');
    const target = manager.getByRole('row', { name: /demo\.1@example\.test/ });
    await target.getByRole('button', { name: 'Vai trò', exact: true }).click();
    dialog = manager.getByRole('dialog');
    assert.equal(await dialog.getByRole('checkbox', { name: /Quản trị viên tối cao/ }).isDisabled(), true);
    await screenshot(manager, 'S09a-gan-vai-tro');
    const auditorRole = dialog.getByRole('checkbox', { name: /Kiểm toán viên/ });
    if (await auditorRole.isChecked()) {
      await auditorRole.uncheck();
      await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await target.getByRole('button', { name: 'Vai trò', exact: true }).click();
    }
    await auditorRole.check();
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await target.getByText('Kiểm toán viên', { exact: true }).waitFor();
    await screenshot(manager, 'S09b-badge-sau-cap-nhat');
    await target.getByRole('button', { name: 'Vai trò', exact: true }).click();
    await auditorRole.uncheck();
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    const auditor = await start();
    await login(auditor, 'auditor');
    await auditor.getByRole('row', { name: /gv\.auditor@example\.test/ }).waitFor();
    assert.equal(await auditor.getByRole('button', { name: '+ Thêm người dùng', exact: true }).count(), 0);
    await screenshot(auditor, 'S05b-auditor');

    const member = await start({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, hasTouch: true });
    await login(member, 'member', undefined, 'Hồ sơ của tôi');
    await member.getByText('Tài khoản không có quyền quản trị.').waitFor();
    assert.equal(await member.getByRole('navigation').getByRole('button').count(), 1);
    assert.equal(await member.evaluate(() => document.documentElement.scrollWidth <= 390), true);
    await screenshot(member, 'S06-S14-member-mobile');
    await member.getByRole('button', { name: 'Đăng xuất' }).click();
    await member.getByRole('heading', { name: 'Đăng nhập' }).waitFor();
    await login(member, 'manager');
    await member.getByRole('row', { name: /gv\.manager@example\.test/ }).waitFor();
    assert.equal(await member.evaluate(() => document.documentElement.scrollWidth <= 390), true);
    await screenshot(member, 'S14-bang-mobile');

    console.log('Chrome: đăng nhập đúng/sai, 4 vai trò, tìm kiếm, validation, gán/gỡ vai trò, chặn xóa role đang dùng và mobile: PASS.');
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { verifyUi };

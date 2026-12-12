const { test: base, expect } = require('@playwright/test');

// Load the real markup, styles and import map without starting a second scene
// and a continuous WebGL render loop alongside the component under test.
const test = base.extend({
    page: async ({ page }, use) => {
        await page.route('**/js/main.js', route => route.fulfill({
            contentType: 'text/javascript',
            body: '',
        }));
        await page.goto('http://localhost:3000');
        await use(page);
    },
});

module.exports = { test, expect };

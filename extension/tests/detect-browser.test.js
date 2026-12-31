require("../shared/api-client.js");

describe("detectBrowser", () => {
  afterEach(() => {
    browser.runtime.getURL.mockImplementation(
      (path) => `chrome-extension://test-id/${path}`
    );
  });

  test("reports Chrome even when it defines a browser namespace", () => {
    expect(window.detectBrowser()).toBe("chrome");
  });

  test("reports Firefox from its extension URL scheme", () => {
    browser.runtime.getURL.mockImplementation(
      (path) => `moz-extension://test-id/${path}`
    );

    expect(window.detectBrowser()).toBe("firefox");
  });
});

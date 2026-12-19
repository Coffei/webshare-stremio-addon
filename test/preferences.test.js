const {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  validatePreferences,
  serializePreferences,
  withinLimits,
  comparePreferredLanguage,
} = require("../src/preferences");

describe("preference validation and compatibility", () => {
  test.each([
    undefined,
    null,
    [],
    "CZ",
    5,
    { preferredLanguage: ["CZ"], maxResolution: {}, maxFileSizeGb: Infinity },
  ])(
    "invalid installed configuration %p falls back to unlimited defaults",
    (value) => expect(normalizePreferences(value)).toEqual(DEFAULT_PREFERENCES),
  );

  test("normalizes form strings and only serializes nondefault settings", () => {
    expect(
      normalizePreferences({
        preferredLanguage: "CZ",
        maxResolution: "1080p",
        maxFileSizeGb: " 1.25 ",
      }),
    ).toEqual({
      preferredLanguage: "CZ",
      maxResolution: 1080,
      maxFileSizeGb: 1.25,
    });
    expect(serializePreferences({})).toEqual({});
    expect(
      serializePreferences({
        preferredLanguage: "any",
        maxResolution: "any",
        maxFileSizeGb: "",
      }),
    ).toEqual({});
    expect(
      serializePreferences({ preferredLanguage: "SK", maxFileSizeGb: "2" }),
    ).toEqual({ preferredLanguage: "SK", maxFileSizeGb: 2 });
  });

  test.each([undefined, null, "any", "", "DE", ["CZ"]])(
    "represents no supported language preference %p as null internally",
    (preferredLanguage) => {
      const normalized = normalizePreferences({ preferredLanguage });
      expect(normalized.preferredLanguage).toBeNull();
      expect(normalizePreferences(normalized)).toEqual(normalized);
      expect(serializePreferences({ preferredLanguage })).toEqual({});
    },
  );

  test.each([720, 1080, 2160])(
    "normalizes resolution %s once and preserves its config label",
    (height) => {
      const label = `${height}p`;
      const preferences = normalizePreferences({ maxResolution: label });
      expect(preferences.maxResolution).toBe(height);
      expect(normalizePreferences(preferences)).toEqual(preferences);
      expect(normalizePreferences({ maxResolution: height })).toEqual(
        preferences,
      );
      expect(serializePreferences(preferences)).toEqual({
        maxResolution: label,
      });
      expect(normalizePreferences(serializePreferences(preferences))).toEqual(
        preferences,
      );
    },
  );

  test.each([
    undefined,
    null,
    "any",
    "",
    "1080",
    "1080i",
    "1080p-extra",
    1080.5,
    4320,
  ])(
    "normalizes an absent or unsupported resolution cap %p to no limit",
    (value) => {
      const preferences = normalizePreferences({ maxResolution: value });
      expect(preferences.maxResolution).toBeNull();
      expect(serializePreferences(preferences)).toEqual({});
    },
  );

  test.each([0.1, "0.1", ".5", "1.", "1.25", 1000, "1000"])(
    "accepts file size %p including the boundaries",
    (value) => {
      expect(
        validatePreferences({ maxFileSizeGb: value }).invalidFields,
      ).toEqual([]);
    },
  );

  test.each([
    -1,
    0,
    "0",
    "0.099",
    1000.001,
    "1001",
    Infinity,
    NaN,
    "Infinity",
    "1e2",
    "0x10",
    "2GB",
    ["1"],
    {},
    true,
  ])("rejects malformed or out-of-range file size %p", (value) => {
    expect(validatePreferences({ maxFileSizeGb: value }).invalidFields).toEqual(
      ["maxFileSizeGb"],
    );
    expect(
      normalizePreferences({ maxFileSizeGb: value }).maxFileSizeGb,
    ).toBeNull();
  });

  test.each([null, undefined, ""])(
    "accepts an omitted optional file-size limit %p",
    (value) => {
      expect(
        validatePreferences({ maxFileSizeGb: value }).invalidFields,
      ).toEqual([]);
      expect(
        normalizePreferences({ maxFileSizeGb: value }).maxFileSizeGb,
      ).toBeNull();
    },
  );

  test("rejects unknown and structured choices rather than trusting submitted form values", () => {
    expect(
      validatePreferences({ preferredLanguage: ["CZ"], maxResolution: "9999p" })
        .invalidFields,
    ).toEqual(["preferredLanguage", "maxResolution"]);
    expect(
      validatePreferences({
        preferredLanguage: "DE",
        maxResolution: { value: "1080p" },
      }).invalidFields,
    ).toEqual(["preferredLanguage", "maxResolution"]);
  });
});

describe("known resolution and size limits", () => {
  test.each([
    ["Example.2024.4k.mkv", false],
    ["Example.2024.4320p.mkv", false],
    ["Example.2024.1080i.mkv", true],
  ])("checks the preference for parsed filename %s", (filename, preferred) => {
    const parsedTitle = require("parse-torrent-title").parse(filename);
    expect(withinLimits({ parsedTitle }, { maxResolution: 1080 })).toBe(
      preferred,
    );
  });

  test.each(["480p", "720p", "1080p", "1080i"])(
    "prefers known resolution %p up to the inclusive limit",
    (resolution) => {
      expect(
        withinLimits({ parsedTitle: { resolution } }, { maxResolution: 1080 }),
      ).toBe(true);
    },
  );

  test.each(["2160p", "4K", "4320p"])(
    "does not prefer resolution %p above the limit",
    (resolution) => {
      expect(
        withinLimits({ parsedTitle: { resolution } }, { maxResolution: 1080 }),
      ).toBe(false);
    },
  );

  test.each([undefined, null, "unknown", "", "1080", 1080])(
    "retains unknown resolution %p with an active limit",
    (resolution) => {
      expect(
        withinLimits({ parsedTitle: { resolution } }, { maxResolution: 720 }),
      ).toBe(true);
    },
  );

  test.each([
    [1.005, 1_005_000_000],
    [2.01, 2_010_000_000],
  ])(
    "rounds a %p GB cap to an inclusive integer-byte boundary",
    (maxFileSizeGb, bytes) => {
      expect(withinLimits({ size: bytes }, { maxFileSizeGb })).toBe(true);
      expect(withinLimits({ size: bytes + 1 }, { maxFileSizeGb })).toBe(false);
    },
  );

  test("uses decimal GB and an inclusive byte boundary", () => {
    expect(withinLimits({ size: 1_249_999_999 }, { maxFileSizeGb: 1.25 })).toBe(
      true,
    );
    expect(withinLimits({ size: 1_250_000_000 }, { maxFileSizeGb: 1.25 })).toBe(
      true,
    );
    expect(withinLimits({ size: 1_250_000_001 }, { maxFileSizeGb: 1.25 })).toBe(
      false,
    );
  });

  test.each([undefined, null, 0, -1, NaN, "unknown"])(
    "retains unknown file size %p",
    (size) => {
      expect(withinLimits({ size }, { maxFileSizeGb: 1 })).toBe(true);
    },
  );

  test("default and malformed installed limits preserve results", () => {
    const large = {
      parsedTitle: { resolution: "4320p" },
      size: 5_000_000_000_000,
    };
    expect(withinLimits(large, normalizePreferences({}))).toBe(true);
    expect(
      withinLimits(
        large,
        normalizePreferences({ maxResolution: "fake", maxFileSizeGb: "bad" }),
      ),
    ).toBe(true);
  });
});

describe("preferred inferred audio within relevance groups", () => {
  const english = { strongMatch: true, match: 0.89, language: "EN" };
  const czech = { strongMatch: true, match: 0.87, language: "CZ|EN" };
  test("promotes a preferred language within the same relevance bucket", () => {
    expect(
      comparePreferredLanguage(czech, english, { preferredLanguage: "CZ" }),
    ).toBeLessThan(0);
    expect(
      comparePreferredLanguage(english, czech, { preferredLanguage: "CZ" }),
    ).toBeGreaterThan(0);
  });

  test.each([
    [0.9, 0.89],
    [0.8, 0.79],
    [0.95, 0.76],
  ])(
    "promotes preferred audio across the former score boundaries: %p vs %p",
    (englishScore, czechScore) => {
      const en = { ...english, match: englishScore };
      const cz = { ...czech, match: czechScore };
      expect(
        comparePreferredLanguage(cz, en, { preferredLanguage: "CZ" }),
      ).toBeLessThan(0);
      expect(
        comparePreferredLanguage(en, cz, { preferredLanguage: "CZ" }),
      ).toBeGreaterThan(0);
    },
  );

  test.each([
    [0.75, 0.74],
    [1, 0.99],
  ])(
    "respects the wider group boundary: %p vs %p",
    (englishScore, czechScore) => {
      expect(
        comparePreferredLanguage(
          { ...czech, match: czechScore },
          { ...english, match: englishScore },
          { preferredLanguage: "CZ" },
        ),
      ).toBe(0);
    },
  );

  test("does not promote a weak match over a strong match in the same score group", () => {
    expect(
      comparePreferredLanguage(
        { ...czech, strongMatch: false, match: 0.5 },
        { ...english, match: 0.51 },
        { preferredLanguage: "CZ" },
      ),
    ).toBe(0);
  });

  test("does not promote a weak match or a lower relevance bucket", () => {
    expect(
      comparePreferredLanguage(
        { ...czech, strongMatch: false, match: 0.49 },
        english,
        { preferredLanguage: "CZ" },
      ),
    ).toBe(0);
    expect(
      comparePreferredLanguage({ ...czech, match: 0.61 }, english, {
        preferredLanguage: "CZ",
      }),
    ).toBe(0);
  });

  test("subtitle tags do not count as preferred audio and unknown language is a fallback", () => {
    expect(
      comparePreferredLanguage(
        { ...czech, language: "CZ titulky|EN" },
        english,
        { preferredLanguage: "CZ" },
      ),
    ).toBe(0);
    expect(
      comparePreferredLanguage(
        czech,
        { ...english, language: null },
        { preferredLanguage: "CZ" },
      ),
    ).toBeLessThan(0);
    expect(
      comparePreferredLanguage({ ...czech, language: ["CZ"] }, english, {
        preferredLanguage: "CZ",
      }),
    ).toBe(0);
  });

  test("no preference preserves the existing comparator", () => {
    expect(
      comparePreferredLanguage(czech, english, { preferredLanguage: null }),
    ).toBe(0);
    expect(comparePreferredLanguage(czech, english, {})).toBe(0);
  });
});

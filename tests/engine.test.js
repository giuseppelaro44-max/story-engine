import { CONFIG } from '../config.js';
import { parseLlmJson } from '../js/engine/jsonParser.js';
import {
  buildRepairMessages,
  buildStylePrompt,
  buildSummaryMessages,
  buildTurnMessages,
  estimateChars,
} from '../js/engine/promptBuilder.js';
import { shouldSummarize, updateSummary } from '../js/engine/summarizer.js';
import { clampHordeDimensions, generateImage as generateHordeImage } from '../js/providers/image/aihorde.js';
import { generateImage as generatePollinationsImage } from '../js/providers/image/pollinations.js';
import {
  ProviderError,
  clearModelsCache,
  getImageProvider,
  getTextProvider,
  listModels,
  withRetry,
} from '../js/providers/registry.js';
import { generateText as generateHordeText, resolveHordeKey } from '../js/providers/text/aihorde.js';
import {
  clearUnsupportedParamsCache,
  generateText as generateOpenAiText,
} from '../js/providers/text/openaiCompat.js';
import { getApiKey, setApiKey } from '../js/settings.js';
import {
  addDirective,
  appendTurn,
  branchFrom,
  createCharacter,
  createStory,
  editTurn,
  popTurn,
  rewindTo,
  tickDirectives,
} from '../js/state.js';
import { escapeHtml } from '../js/utils.js';

const suites = [];
let currentSuite = null;

function describe(name, fn) {
  const suite = { name, tests: [] };
  suites.push(suite);
  currentSuite = suite;
  fn();
  currentSuite = null;
}

function it(name, fn) {
  currentSuite.tests.push({ name, fn });
}

function assert(cond, msg = 'Assertion failed') {
  if (!cond) throw new Error(msg);
}

function assertEqual(actual, expected, msg = '') {
  if (actual !== expected) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertDeepEqual(actual, expected, msg = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ${b}, got ${a}`);
  }
}

async function assertRejects(fn, check, msg = 'Expected rejection') {
  let rejected = false;
  try {
    await fn();
  } catch (err) {
    rejected = true;
    if (check) check(err);
  }
  if (!rejected) throw new Error(msg);
}

function withMockedSettings(patch, fn) {
  const prev = localStorage.getItem('se.settings');
  const next = prev ? { ...JSON.parse(prev), ...patch } : patch;
  localStorage.setItem('se.settings', JSON.stringify(next));
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === null) localStorage.removeItem('se.settings');
      else localStorage.setItem('se.settings', prev);
    });
}

function makeSampleState() {
  const hero = createCharacter({
    id: 'c1',
    name: 'Lyra Vance',
    description: 'Appearance: Silver hair, amber eyes.\nClothing: Dark leather coat.',
  });
  const ally = createCharacter({
    id: 'c2',
    name: 'Kael',
    description: 'Appearance: Tall, scarred.\nClothing: Iron pauldrons.',
  });
  return createStory({
    title: 'Shadows of Valenhold',
    setting: 'A mist-covered harbor at midnight.',
    characters: [hero, ally],
    protagonistId: 'c1',
    style: 'darkFantasy',
  });
}

// =========================================================================
// 1. jsonParser tests (18 cases)
// =========================================================================
describe('jsonParser', () => {
  it('parses clean JSON', () => {
    const res = parseLlmJson(
      '{"narrative":"You step onto the pier.","image_prompt":"A foggy pier at night","suggested_actions":["Wait","Walk","Call out"]}',
    );
    assert(res.ok, 'should succeed');
    assertEqual(res.data.narrative, 'You step onto the pier.');
    assertEqual(res.data.image_prompt, 'A foggy pier at night');
    assertDeepEqual(res.data.suggested_actions, ['Wait', 'Walk', 'Call out']);
  });

  it('strips ```json markdown fences', () => {
    const res = parseLlmJson('```json\n{"narrative":"Inside fence.","image_prompt":"Lantern","suggested_actions":[]}\n```');
    assert(res.ok);
    assertEqual(res.data.narrative, 'Inside fence.');
  });

  it('strips generic ``` fences', () => {
    const res = parseLlmJson('```\n{"narrative":"Generic fence.","image_prompt":"Dock"}\n```');
    assert(res.ok);
    assertEqual(res.data.narrative, 'Generic fence.');
  });

  it('extracts JSON surrounded by prose before and after', () => {
    const res = parseLlmJson('Sure! Here is your turn:\n{"narrative":"Rain falls.","image_prompt":"Rainy street"}\nEnjoy the story!');
    assert(res.ok);
    assertEqual(res.data.narrative, 'Rain falls.');
    assertEqual(res.data.image_prompt, 'Rainy street');
  });

  it('handles braces inside string values', () => {
    const res = parseLlmJson('Intro text {"narrative":"She reads {rune:alpha} and {omega} on the gate.","image_prompt":"Gate with {glowing} runes"} trailing');
    assert(res.ok);
    assertEqual(res.data.narrative, 'She reads {rune:alpha} and {omega} on the gate.');
    assertEqual(res.data.image_prompt, 'Gate with {glowing} runes');
  });

  it('handles smart typographic quotes', () => {
    const res = parseLlmJson('{\u201Cnarrative\u201D:\u201CThe bell tolls.\u201D,\u201Cimage_prompt\u201D:\u201CBell tower\u201D}');
    assert(res.ok);
    assertEqual(res.data.narrative, 'The bell tolls.');
    assertEqual(res.data.image_prompt, 'Bell tower');
  });

  it('handles trailing commas in object and array', () => {
    const res = parseLlmJson('{"narrative":"Footsteps echo.","image_prompt":"Alley","suggested_actions":["Hide","Run",],}');
    assert(res.ok);
    assertDeepEqual(res.data.suggested_actions, ['Hide', 'Run']);
  });

  it('repairs literal newlines inside string values', () => {
    const res = parseLlmJson('{"narrative":"Line one.\n\nLine two.","image_prompt":"Dark room"}');
    assert(res.ok);
    assertEqual(res.data.narrative, 'Line one.\n\nLine two.');
  });

  it('defaults missing image_prompt to empty string', () => {
    const res = parseLlmJson('{"narrative":"Only prose here."}');
    assert(res.ok);
    assertEqual(res.data.image_prompt, '');
  });

  it('accepts imagePrompt alias', () => {
    const res = parseLlmJson('{"narrative":"Hi","imagePrompt":"Alias one"}');
    assert(res.ok);
    assertEqual(res.data.image_prompt, 'Alias one');
  });

  it('accepts image alias', () => {
    const res = parseLlmJson('{"narrative":"Hi","image":"Alias two"}');
    assert(res.ok);
    assertEqual(res.data.image_prompt, 'Alias two');
  });

  it('splits suggested_actions when provided as newline-separated string', () => {
    const res = parseLlmJson('{"narrative":"Hi","suggested_actions":"Check door\nListen closely\nStep back"}');
    assert(res.ok);
    assertDeepEqual(res.data.suggested_actions, ['Check door', 'Listen closely', 'Step back']);
  });

  it('slices suggested_actions > 3 items and filters empty entries', () => {
    const res = parseLlmJson('{"narrative":"Hi","suggested_actions":["", "One", "  ", "Two", "Three", "Four"]}');
    assert(res.ok);
    assertDeepEqual(res.data.suggested_actions, ['One', 'Two', 'Three']);
  });

  it('accepts suggestions and actions aliases', () => {
    const r1 = parseLlmJson('{"narrative":"A","suggestions":["S1","S2"]}');
    const r2 = parseLlmJson('{"narrative":"B","actions":["A1","A2"]}');
    assert(r1.ok && r2.ok);
    assertDeepEqual(r1.data.suggested_actions, ['S1', 'S2']);
    assertDeepEqual(r2.data.suggested_actions, ['A1', 'A2']);
  });

  it('rejects empty narrative with ok:false', () => {
    const res = parseLlmJson('{"narrative":"   ","image_prompt":"Scene"}');
    assertEqual(res.ok, false);
  });

  it('rejects truncated JSON with ok:false', () => {
    const res = parseLlmJson('{"narrative":"Cut off mid-way');
    assertEqual(res.ok, false);
  });

  it('rejects array root with ok:false', () => {
    const res = parseLlmJson('[{"narrative":"Inside array"}]');
    assertEqual(res.ok, false);
  });

  it('strips UTF-8 BOM and normalizes CRLF', () => {
    const res = parseLlmJson('\uFEFF{"narrative":"Line 1\\r\\nLine 2","image_prompt":"Scene\\r\\nDetail"}');
    assert(res.ok);
    assertEqual(res.data.narrative, 'Line 1\nLine 2');
    assertEqual(res.data.image_prompt, 'Scene\nDetail');
  });
});

// =========================================================================
// 2. promptBuilder tests
// =========================================================================
describe('promptBuilder', () => {
  it('builds all required sections in exact order', () => {
    let state = makeSampleState();
    state = addDirective(state, 'Keep dialogue tense', 2);
    state = appendTurn(state, {
      index: 0,
      userInput: '[BEGIN]',
      storytellerNote: '',
      narrative: 'You arrive at the dock.',
      imagePrompt: 'Foggy dock',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: Date.now(),
    });

    const msgs = buildTurnMessages(state, 'Open the crate', 'A rat scurries out', CONFIG);
    assertEqual(msgs.length, 2);
    assertEqual(msgs[0].role, 'system');
    assertEqual(msgs[1].role, 'user');

    const user = msgs[1].content;
    const headers = [
      '=== SETTING ===',
      '=== CHARACTERS ===',
      '=== ACTIVE DIRECTIVES ===',
      '=== STORY SO FAR (summary) ===',
      '=== RECENT TURNS ===',
      '=== STORYTELLER NOTE (make this happen this turn) ===',
      '=== PLAYER ACTION ===',
    ];
    let lastPos = -1;
    for (const h of headers) {
      const pos = user.indexOf(h);
      assert(pos > lastPos, `Missing or out-of-order section: ${h}`);
      lastPos = pos;
    }
    assert(user.includes('Keep dialogue tense (2 turns left)'), 'Directive TTL included');
    assert(user.includes('A rat scurries out'), 'Storyteller note included');
    assert(user.includes('Open the crate'), 'Player action included');
  });

  it('uses opening scene instruction on turn 0 [BEGIN]', () => {
    const state = makeSampleState();
    const msgs = buildTurnMessages(state, '[BEGIN]', '', CONFIG);
    assert(
      msgs[1].content.includes('Begin the story with an opening scene that introduces the setting and the characters.'),
      'Turn 0 action should expand [BEGIN]',
    );
  });

  it('switches between second-person protagonist and third-person narrator', () => {
    const withProtag = makeSampleState();
    const m1 = buildTurnMessages(withProtag, '[BEGIN]', '', CONFIG);
    assert(m1[0].content.includes('second person ("you"), addressing the protagonist Lyra Vance'));
    assert(m1[1].content.includes('--- Lyra Vance (PROTAGONIST) ---'));

    const noProtag = { ...withProtag, protagonistId: null };
    const m2 = buildTurnMessages(noProtag, '[BEGIN]', '', CONFIG);
    assert(m2[0].content.includes('third person, past tense.'));
    assert(!m2[1].content.includes('(PROTAGONIST)'));
  });

  it('omits STORYTELLER NOTE section when note is blank', () => {
    const state = makeSampleState();
    const msgs = buildTurnMessages(state, 'Look around', '   ', CONFIG);
    assert(!msgs[1].content.includes('=== STORYTELLER NOTE'));
  });

  it('toggles suggested_actions schema and rules based on settings', () => {
    const state = makeSampleState();
    const onMsgs = buildTurnMessages(state, '[BEGIN]', '', {
      ...CONFIG,
      narrative: { targetWords: [100, 180], suggestedActions: true },
    });
    assert(onMsgs[0].content.includes('"suggested_actions": [string, string, string]'));
    assert(onMsgs[0].content.includes('=== RULES FOR "suggested_actions" ==='));
    assert(onMsgs[0].content.includes('100-180 words'));

    const offMsgs = buildTurnMessages(state, '[BEGIN]', '', {
      ...CONFIG,
      narrative: { targetWords: [100, 180], suggestedActions: false },
    });
    assert(!offMsgs[0].content.includes('suggested_actions'));
    assert(!offMsgs[0].content.includes('=== RULES FOR "suggested_actions" ==='));
  });

  it('builds styled image prompt and estimates chars', () => {
    const styled = buildStylePrompt('A hooded traveler on a bridge', 'cinematic', CONFIG);
    assert(styled.startsWith('cinematic film still,'));
    assert(styled.includes('A hooded traveler on a bridge'));
    assert(styled.endsWith('color graded'));
    assertEqual(buildStylePrompt('   ', 'cinematic', CONFIG), '');

    const total = estimateChars([{ content: 'abc' }, { content: '12345' }]);
    assertEqual(total, 8);
  });

  it('builds repair and summary messages', () => {
    const state = makeSampleState();
    const base = buildTurnMessages(state, '[BEGIN]', '', CONFIG);
    const repair = buildRepairMessages(base, 'not json', CONFIG);
    assertEqual(repair.length, 4);
    assertEqual(repair[2].role, 'assistant');
    assert(repair[3].content.includes('Reply again with ONLY the JSON object'));

    const withTurn = appendTurn(state, {
      index: 0,
      userInput: '[BEGIN]',
      storytellerNote: '',
      narrative: 'You entered the inn.',
      imagePrompt: 'Inn',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: Date.now(),
    });
    const sumMsgs = buildSummaryMessages(withTurn, CONFIG);
    assert(sumMsgs[0].content.includes('running summary'));
    assert(sumMsgs[1].content.includes('You entered the inn.'));
  });
});

// =========================================================================
// 3. state.js mutators
// =========================================================================
describe('state.js mutators', () => {
  it('tickDirectives decrements finite directives and keeps permanent ones', () => {
    let s = makeSampleState();
    s = addDirective(s, 'Permanent rule', null);
    s = addDirective(s, 'One turn rule', 1);
    s = addDirective(s, 'Two turn rule', 2);

    s = tickDirectives(s);
    assertEqual(s.activeDirectives.length, 2);
    assertEqual(s.activeDirectives[0].text, 'Permanent rule');
    assertEqual(s.activeDirectives[0].turnsLeft, null);
    assertEqual(s.activeDirectives[1].text, 'Two turn rule');
    assertEqual(s.activeDirectives[1].turnsLeft, 1);
  });

  it('popTurn restores summary, summarizedUpTo, activeDirectives, and currentImagePrompt', () => {
    let s = makeSampleState();
    s = addDirective(s, 'Permanent', null);
    const dirsBefore0 = s.activeDirectives;
    s = appendTurn(s, {
      index: 0,
      userInput: '[BEGIN]',
      storytellerNote: '',
      narrative: 'Turn 0',
      imagePrompt: 'Prompt 0',
      suggestedActions: [],
      imageIds: ['img0'],
      selectedImageId: 'img0',
      summaryAfter: 'Summary after 0',
      summarizedUpToAfter: 0,
      directivesBefore: dirsBefore0,
      edited: false,
      createdAt: 1,
    });
    s.summary = 'Summary after 0';
    s.summarizedUpTo = 0;

    s = addDirective(s, 'Temp', 3);
    const dirsBefore1 = s.activeDirectives;
    s = appendTurn(s, {
      index: 1,
      userInput: 'Walk north',
      storytellerNote: '',
      narrative: 'Turn 1',
      imagePrompt: 'Prompt 1',
      suggestedActions: [],
      imageIds: ['img1'],
      selectedImageId: 'img1',
      summaryAfter: 'Summary after 1',
      summarizedUpToAfter: 1,
      directivesBefore: dirsBefore1,
      edited: false,
      createdAt: 2,
    });
    s.summary = 'Summary after 1';
    s.summarizedUpTo = 1;

    const { state: poppedState, poppedTurn } = popTurn(s);
    assertEqual(poppedTurn.index, 1);
    assertEqual(poppedState.turns.length, 1);
    assertEqual(poppedState.summary, 'Summary after 0');
    assertEqual(poppedState.summarizedUpTo, 0);
    assertEqual(poppedState.currentImagePrompt, 'Prompt 0');
    assertEqual(poppedState.activeDirectives.length, 2);
  });

  it('rewindTo keeps turns 0..index and returns removed imageIds', () => {
    let s = makeSampleState();
    for (let i = 0; i < 3; i += 1) {
      const snap = [...s.activeDirectives];
      s = appendTurn(s, {
        index: i,
        userInput: `Act ${i}`,
        storytellerNote: '',
        narrative: `Narr ${i}`,
        imagePrompt: `Img ${i}`,
        suggestedActions: [],
        imageIds: [`img-${i}-a`, `img-${i}-b`],
        selectedImageId: `img-${i}-a`,
        summaryAfter: `Sum ${i}`,
        summarizedUpToAfter: i,
        directivesBefore: snap,
        edited: false,
        createdAt: i + 1,
      });
      if (i === 0) s = addDirective(s, 'Added after turn 0', 5);
    }

    const { state: rewound, removedImageIds } = rewindTo(s, 0);
    assertEqual(rewound.turns.length, 1);
    assertEqual(rewound.summary, 'Sum 0');
    assertEqual(rewound.summarizedUpTo, 0);
    assertEqual(rewound.currentImagePrompt, 'Img 0');
    assertEqual(rewound.activeDirectives.length, 1);
    assertDeepEqual(removedImageIds, ['img-1-a', 'img-1-b', 'img-2-a', 'img-2-b']);
  });

  it('branchFrom creates new storyId, parentStoryId, (ramo) title, and imageIdMap', () => {
    let s = makeSampleState();
    s = appendTurn(s, {
      index: 0,
      userInput: '[BEGIN]',
      storytellerNote: '',
      narrative: 'Start',
      imagePrompt: 'Start img',
      suggestedActions: [],
      imageIds: ['old-1'],
      selectedImageId: 'old-1',
      summaryAfter: 'Sum 0',
      summarizedUpToAfter: 0,
      directivesBefore: [],
      edited: false,
      createdAt: 1,
    });
    s = appendTurn(s, {
      index: 1,
      userInput: 'Next',
      storytellerNote: '',
      narrative: 'End',
      imagePrompt: 'End img',
      suggestedActions: [],
      imageIds: ['old-2'],
      selectedImageId: 'old-2',
      summaryAfter: 'Sum 1',
      summarizedUpToAfter: 1,
      directivesBefore: [],
      edited: false,
      createdAt: 2,
    });

    const { state: branched, imageIdMap } = branchFrom(s, 0);
    assert(branched.storyId !== s.storyId, 'New storyId required');
    assertEqual(branched.parentStoryId, s.storyId);
    assertEqual(branched.title, 'Shadows of Valenhold (ramo)');
    assertEqual(branched.turns.length, 1);
    assertEqual(imageIdMap.length, 1);
    assertEqual(imageIdMap[0].oldId, 'old-1');
    assert(imageIdMap[0].newId !== 'old-1');
    assertEqual(branched.turns[0].selectedImageId, imageIdMap[0].newId);
  });

  it('editTurn updates fields, marks edited=true, and updates currentImagePrompt on last turn', () => {
    let s = makeSampleState();
    s = appendTurn(s, {
      index: 0,
      userInput: 'Original action',
      storytellerNote: '',
      narrative: 'Original narrative',
      imagePrompt: 'Old prompt',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: 1,
    });
    const edited = editTurn(s, 0, {
      userInput: 'Updated action',
      narrative: 'Updated narrative',
      imagePrompt: 'Updated prompt',
    });
    assertEqual(edited.turns[0].userInput, 'Updated action');
    assertEqual(edited.turns[0].narrative, 'Updated narrative');
    assertEqual(edited.turns[0].imagePrompt, 'Updated prompt');
    assertEqual(edited.turns[0].edited, true);
    assertEqual(edited.currentImagePrompt, 'Updated prompt');
  });
});

// =========================================================================
// 4. summarizer tests
// =========================================================================
describe('summarizer', () => {
  it('shouldSummarize triggers based on summarizeEvery threshold', () => {
    let s = makeSampleState();
    assertEqual(shouldSummarize(s, CONFIG), false);
    for (let i = 0; i < 3; i += 1) {
      s = appendTurn(s, {
        index: i,
        userInput: 'a',
        storytellerNote: '',
        narrative: 'b',
        imagePrompt: '',
        suggestedActions: [],
        imageIds: [],
        selectedImageId: null,
        summaryAfter: '',
        directivesBefore: [],
        edited: false,
        createdAt: i,
      });
    }
    // lastIndex=2, summarizedUpTo=-1 => diff 3 < 4
    assertEqual(shouldSummarize(s, CONFIG), false);
    s = appendTurn(s, {
      index: 3,
      userInput: 'a',
      storytellerNote: '',
      narrative: 'b',
      imagePrompt: '',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: 3,
    });
    // lastIndex=3, summarizedUpTo=-1 => diff 4 >= 4
    assertEqual(shouldSummarize(s, CONFIG), true);
  });

  it('updateSummary updates summary and summarizedUpTo in mock mode', async () => {
    let s = makeSampleState();
    s = appendTurn(s, {
      index: 0,
      userInput: 'Open gate',
      storytellerNote: '',
      narrative: 'The iron gate creaks open.',
      imagePrompt: '',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: 1,
    });

    await withMockedSettings({ mockMode: true }, async () => {
      const res = await updateSummary(s, CONFIG);
      assertEqual(res.summarizedUpTo, 0);
      assert(res.summary.includes('iron gate creaks open'), 'Mock summary should include NEW EVENTS');
    });
  });

  it('updateSummary returns previous values without throwing on provider error', async () => {
    let s = makeSampleState();
    s.summary = 'Existing summary';
    s.summarizedUpTo = 0;
    s = appendTurn(s, {
      index: 0,
      userInput: 'a',
      storytellerNote: '',
      narrative: 'b',
      imagePrompt: '',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: 'Existing summary',
      summarizedUpToAfter: 0,
      directivesBefore: [],
      edited: false,
      createdAt: 1,
    });
    s = appendTurn(s, {
      index: 1,
      userInput: 'c',
      storytellerNote: '',
      narrative: 'd',
      imagePrompt: '',
      suggestedActions: [],
      imageIds: [],
      selectedImageId: null,
      summaryAfter: '',
      directivesBefore: [],
      edited: false,
      createdAt: 2,
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });
    try {
      await withMockedSettings({ mockMode: false }, async () => {
        const res = await updateSummary(s, CONFIG);
        assertEqual(res.summary, 'Existing summary');
        assertEqual(res.summarizedUpTo, 0);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

// =========================================================================
// 5. withRetry tests
// =========================================================================
describe('withRetry', () => {
  it('retries on rate, server, and timeout errors', async () => {
    for (const kind of ['rate', 'server', 'timeout']) {
      let calls = 0;
      const result = await withRetry(
        async () => {
          calls += 1;
          if (calls < 3) throw new ProviderError(kind, `Transient ${kind}`);
          return 'ok';
        },
        { max: 2, baseDelayMs: 5 },
      );
      assertEqual(result, 'ok');
      assertEqual(calls, 3, `Expected 3 calls for ${kind}`);
    }
  });

  it('does NOT retry on auth, quota, network, or offline errors', async () => {
    for (const kind of ['auth', 'quota', 'network', 'offline']) {
      let calls = 0;
      await assertRejects(
        () => withRetry(
          async () => {
            calls += 1;
            throw new ProviderError(kind, `Fatal ${kind}`);
          },
          { max: 2, baseDelayMs: 5 },
        ),
        (err) => {
          assert(err instanceof ProviderError);
          assertEqual(err.kind, kind);
        },
      );
      assertEqual(calls, 1, `Should not retry ${kind}`);
    }
  });

  it('respects AbortSignal', async () => {
    const ac = new AbortController();
    let calls = 0;
    await assertRejects(
      () => withRetry(
        async () => {
          calls += 1;
          ac.abort();
          throw new ProviderError('rate', '429');
        },
        { max: 2, baseDelayMs: 50, signal: ac.signal },
      ),
      (err) => assertEqual(err.name, 'AbortError'),
    );
    assertEqual(calls, 1);
  });
});

// =========================================================================
// 6. openaiCompat & pollinations providers tests
// =========================================================================
describe('openaiCompat & providers', () => {
  it('falls back on 400 response_format and remembers for session', async () => {
    clearUnsupportedParamsCache();
    const seenBodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      const body = JSON.parse(opts.body);
      seenBodies.push(body);
      if (body.response_format) {
        return new Response(JSON.stringify({ error: { message: 'response_format json_object not supported' } }), { status: 400 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"narrative":"ok"}' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      const r1 = await generateOpenAiText({
        messages: [{ role: 'user', content: 'hi' }],
        model: 'test-model-rf',
        baseUrl: 'https://mock.local/v1',
        jsonMode: true,
        apiKey: 'pk_test',
      });
      assertEqual(r1, '{"narrative":"ok"}');
      assertEqual(seenBodies.length, 2);
      assert('response_format' in seenBodies[0]);
      assert(!('response_format' in seenBodies[1]));

      // Second call should skip response_format immediately (1 request)
      const r2 = await generateOpenAiText({
        messages: [{ role: 'user', content: 'hi again' }],
        model: 'test-model-rf',
        baseUrl: 'https://mock.local/v1',
        jsonMode: true,
        apiKey: 'pk_test',
      });
      assertEqual(r2, '{"narrative":"ok"}');
      assertEqual(seenBodies.length, 3);
      assert(!('response_format' in seenBodies[2]));
    } finally {
      globalThis.fetch = origFetch;
      clearUnsupportedParamsCache();
    }
  });

  it('falls back on 400 temperature and max_tokens -> max_completion_tokens', async () => {
    clearUnsupportedParamsCache();
    const seenBodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      const body = JSON.parse(opts.body);
      seenBodies.push(body);
      if ('temperature' in body) {
        return new Response('Unsupported parameter: temperature', { status: 400 });
      }
      if ('max_tokens' in body) {
        return new Response('Use max_completion_tokens instead of max_tokens', { status: 400 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'clean reply' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      const res = await generateOpenAiText({
        messages: [{ role: 'user', content: 'hi' }],
        model: 'test-model-temp',
        baseUrl: 'https://mock.local/v1',
        temperature: 0.9,
        maxTokens: 500,
        jsonMode: false,
      });
      assertEqual(res, 'clean reply');
      assertEqual(seenBodies.length, 3);
      assert('temperature' in seenBodies[0]);
      assert(!('temperature' in seenBodies[1]));
      assert('max_tokens' in seenBodies[1]);
      assertEqual(seenBodies[2].max_completion_tokens, 500);
      assert(!('max_tokens' in seenBodies[2]));
    } finally {
      globalThis.fetch = origFetch;
      clearUnsupportedParamsCache();
    }
  });

  it('maps HTTP 401/402/429/500 and TypeError to ProviderError kinds', async () => {
    const origFetch = globalThis.fetch;
    const cases = [
      { status: 401, body: 'Unauthorized', kind: 'auth' },
      { status: 402, body: 'Insufficient pollen', kind: 'quota' },
      { status: 429, body: 'Too many requests', kind: 'rate' },
      { status: 502, body: 'Bad gateway', kind: 'server' },
    ];
    try {
      for (const c of cases) {
        globalThis.fetch = async () => new Response(c.body, { status: c.status });
        await assertRejects(
          () => generateOpenAiText({
            messages: [{ role: 'user', content: 'hi' }],
            model: 'm',
            baseUrl: 'https://mock.local/v1',
          }),
          (err) => {
            assert(err instanceof ProviderError);
            assertEqual(err.kind, c.kind);
          },
        );
      }

      globalThis.fetch = async () => { throw new TypeError('Load failed'); };
      await assertRejects(
        () => generateOpenAiText({
          messages: [{ role: 'user', content: 'hi' }],
          model: 'm',
          baseUrl: 'https://mock.local/v1',
        }),
        (err) => {
          assert(err instanceof ProviderError);
          assertEqual(err.kind, 'network');
        },
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('image/pollinations handles CORS TypeError fallback to ?key= and validates image/*', async () => {
    const origFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, opts });
      if (calls.length === 1) {
        throw new TypeError('Load failed');
      }
      return new Response(new Blob(['fakeimg'], { type: 'image/png' }), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    };

    try {
      const blob = await generatePollinationsImage({
        prompt: 'A moonlit castle',
        model: 'flux',
        width: 1024,
        height: 768,
        seed: 42,
        apiKey: 'pk_123',
        baseUrl: 'https://gen.pollinations.ai/image/',
      });
      assertEqual(blob.type, 'image/png');
      assertEqual(calls.length, 2);
      assertEqual(calls[0].opts.headers.Authorization, 'Bearer pk_123');
      assert(calls[1].url.includes('&key=pk_123'));
      assert(!calls[1].opts.headers);

      // Non-image content-type should throw bad_response
      globalThis.fetch = async () => new Response('<html>error</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
      await assertRejects(
        () => generatePollinationsImage({ prompt: 'castle' }),
        (err) => assertEqual(err.kind, 'bad_response'),
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('listModels sorts healthy official free models first and mock providers work', async () => {
    clearModelsCache();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({
      data: [
        { id: 'paid-model', title: 'Paid', type: 'text', paid_only: true, community: false, health: 'healthy' },
        { id: 'comm-model', title: 'Community', type: 'text', paid_only: false, community: true, health: 'healthy' },
        { id: 'free-official', title: 'Official Free', type: 'text', paid_only: false, community: false, health: 'healthy', supported_parameters: ['max_tokens'] },
        { id: 'flux-img', title: 'Flux', type: 'image', paid_only: false, community: false, health: 'healthy' },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    try {
      await withMockedSettings({
        mockMode: false,
        text: { provider: 'pollinations' },
        image: { provider: 'pollinations' },
      }, async () => {
        const models = await listModels({ forceRefresh: true });
        assertEqual(models.text[0].id, 'free-official');
        assertEqual(models.text[1].id, 'comm-model');
        assertEqual(models.text[2].id, 'paid-model');
        assertEqual(models.image[0].id, 'flux-img');
      });
    } finally {
      globalThis.fetch = origFetch;
      clearModelsCache();
    }

    await withMockedSettings({ mockMode: true }, async () => {
      const txt = getTextProvider();
      const img = getImageProvider();
      const raw = await txt.generateText({
        messages: [
          { role: 'system', content: 'Narrator' },
          { role: 'user', content: '=== ACTIVE DIRECTIVES ===\n- Slow pacing\n\n=== STORYTELLER NOTE ===\nBell rings\n\n=== PLAYER ACTION ===\nEnter the tavern' },
        ],
      });
      const parsed = parseLlmJson(raw);
      assert(parsed.ok);
      assert(parsed.data.narrative.includes('Enter the tavern'));
      assert(parsed.data.narrative.includes('Slow pacing'));
      assert(parsed.data.narrative.includes('Bell rings'));

      const blob = await img.generateImage({
        prompt: 'cinematic film still, A dark tavern, anamorphic lens',
        width: 512,
        height: 512,
        seed: 77,
      });
      assertEqual(blob.type, 'image/svg+xml');
      const svgText = await blob.text();
      assert(svgText.includes('Seed: 77'));
      assert(svgText.includes('Cinematic'));
    });
  });

  it('AI Horde resolves keys safely, clamps dimensions, and runs async text & image flows', async () => {
    assertEqual(resolveHordeKey(''), '0000000000');
    assertEqual(resolveHordeKey('pk_pollinations_123'), '0000000000');
    assertEqual(resolveHordeKey('sk-openrouter-123'), '0000000000');
    assertEqual(resolveHordeKey('my-horde-key'), 'my-horde-key');

    assertDeepEqual(clampHordeDimensions(1024, 768), { width: 768, height: 512 });
    assertDeepEqual(clampHordeDimensions(768, 1024), { width: 512, height: 768 });
    assertDeepEqual(clampHordeDimensions(1024, 1024), { width: 640, height: 640 });
    assertDeepEqual(clampHordeDimensions(256, 256), { width: 512, height: 512 });

    await withMockedSettings({ text: { provider: 'aihorde', apiKey: 'pk_old_key' } }, async () => {
      assertEqual(getApiKey('text'), '');
      setApiKey('text', 'pk_still_wrong', 'pollinations');
      assertEqual(getApiKey('text', 'aihorde'), '');
      assertEqual(getApiKey('text', 'pollinations'), 'pk_still_wrong');
    });

    const origFetch = globalThis.fetch;
    try {
      // Mock AI Horde text submit + poll with ChatML '{' prefill
      let textSubmitBody = null;
      globalThis.fetch = async (url, opts) => {
        if (String(url).includes('/generate/text/async')) {
          textSubmitBody = JSON.parse(opts.body);
          assertEqual(opts.headers.apikey, '0000000000');
          return new Response(JSON.stringify({ id: 'txt-job-1' }), { status: 202 });
        }
        if (String(url).includes('/generate/text/status/txt-job-1')) {
          return new Response(JSON.stringify({
            done: true,
            generations: [{ text: '"narrative":"Hello","image_prompt":"Lantern","suggested_actions":["Go"]}<|im_end|>' }],
          }), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      };

      const txt = await generateHordeText({
        messages: [{ role: 'system', content: 'Narrator' }, { role: 'user', content: 'Open door' }],
        model: 'koboldcpp/G4-MeroMero-26B-A4B-it-uncensored-heretic',
        jsonMode: true,
        apiKey: 'pk_ignored',
      });
      assert(textSubmitBody.prompt.endsWith('<|im_start|>assistant\n{'));
      const parsed = parseLlmJson(txt);
      assert(parsed.ok);
      assertEqual(parsed.data.narrative, 'Hello');

      // Mock AI Horde image submit (403 KudosUpfront -> retry 512x512 -> check -> status base64 webp)
      let imgAttempts = 0;
      globalThis.fetch = async (url, opts) => {
        if (String(url).includes('/generate/async')) {
          imgAttempts += 1;
          const body = JSON.parse(opts.body);
          if (imgAttempts === 1) {
            assertEqual(body.params.width, 768);
            return new Response(JSON.stringify({ rc: 'KudosUpfront', message: 'KudosUpfront' }), { status: 403 });
          }
          assertEqual(body.params.width, 512);
          return new Response(JSON.stringify({ id: 'img-job-1' }), { status: 202 });
        }
        if (String(url).includes('/generate/check/img-job-1')) {
          return new Response(JSON.stringify({ done: true }), { status: 200 });
        }
        if (String(url).includes('/generate/status/img-job-1')) {
          return new Response(JSON.stringify({
            generations: [{ img: btoa('fake-webp-bytes') }],
          }), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      };

      const blob = await generateHordeImage({
        prompt: 'A glowing lantern',
        model: 'Deliberate',
        width: 1024,
        height: 768,
        seed: 99,
      });
      assertEqual(imgAttempts, 2);
      assertEqual(blob.type, 'image/webp');
      assertEqual(await blob.text(), 'fake-webp-bytes');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

// =========================================================================
// Runner & DOM rendering
// =========================================================================
async function runAll() {
  const resultsEl = document.getElementById('results');
  const summaryEl = document.getElementById('summary');
  resultsEl.innerHTML = '';

  let total = 0;
  let passed = 0;
  let failed = 0;

  for (const suite of suites) {
    const suiteEl = document.createElement('section');
    suiteEl.className = 'suite';

    let suitePassed = 0;
    const casesFrag = document.createDocumentFragment();

    for (const test of suite.tests) {
      total += 1;
      const caseEl = document.createElement('div');
      caseEl.className = 'case';
      try {
        await test.fn();
        passed += 1;
        suitePassed += 1;
        caseEl.innerHTML = `<div class="case-row"><span class="badge-pass">✓</span><span>${escapeHtml(test.name)}</span></div>`;
      } catch (err) {
        failed += 1;
        const msg = err?.stack || err?.message || String(err);
        caseEl.innerHTML = `<div class="case-row"><span class="badge-fail">✕</span><span>${escapeHtml(test.name)}</span></div><pre class="err-box">${escapeHtml(msg)}</pre>`;
      }
      casesFrag.appendChild(caseEl);
    }

    const headEl = document.createElement('div');
    headEl.className = 'suite-head';
    headEl.innerHTML = `<span>${escapeHtml(suite.name)}</span><span class="suite-count">${suitePassed}/${suite.tests.length}</span>`;
    suiteEl.appendChild(headEl);
    suiteEl.appendChild(casesFrag);
    resultsEl.appendChild(suiteEl);
  }

  summaryEl.innerHTML = `
    <span class="pill">Total: ${total}</span>
    <span class="pill ok">Passed: ${passed}</span>
    <span class="pill ${failed > 0 ? 'fail' : 'ok'}">Failed: ${failed}</span>
  `;

  window.__TEST_SUMMARY__ = { total, passed, failed };
}

runAll();

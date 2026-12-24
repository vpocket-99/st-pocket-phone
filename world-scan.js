// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from SillyTavern 1.16.0 (30e66f0ea), public/scripts/world-info.js.
// Copyright SillyTavern contributors. See LICENSE-world-info.txt.
// Pocket Phone changes: scope the scan to explicit inputs. No host chat,
// global activations, extension prompts, author notes, events or global macros.
// The caller supplies a copy of the phone window's metadata and commits it
// only on delivery. Ordering, trigger tests and budget use the upstream rules.

const world_info_logic = {
    AND_ANY: 0,
    NOT_ALL: 1,
    NOT_ANY: 2,
    AND_ALL: 3,
};

/**
 * @enum {number} Possible states of the WI evaluation
 */
const scan_state = {
    /**
     * The scan will be stopped.
     */
    NONE: 0,
    /**
     * Initial state.
     */
    INITIAL: 1,
    /**
     * The scan is triggered by a recursion step.
     */
    RECURSION: 2,
    /**
     * The scan is triggered by a min activations depth skew.
     */
    MIN_ACTIVATIONS: 3,
};
const sortFn = (a, b) => b.order - a.order;
const DEFAULT_DEPTH = 4;
const DEFAULT_WEIGHT = 100;
const MAX_SCAN_DEPTH = 1000;
const KNOWN_DECORATORS = ['@@activate', '@@dont_activate'];
const world_info_position = {
    before: 0,
    after: 1,
    ANTop: 2,
    ANBottom: 3,
    atDepth: 4,
    EMTop: 5,
    EMBottom: 6,
    outlet: 7,
};

const wi_anchor_position = {
    before: 0,
    after: 1,
};
function parseRegexFromString(input) {
    // Extracting the regex pattern and flags
    let match = input.match(/^\/([\w\W]+?)\/([gimsuy]*)$/);
    if (!match) {
        return null; // Not a valid regex format
    }

    let [, pattern, flags] = match;

    // If we find any unescaped slash delimiter, we also exit out.
    // JS doesn't care about delimiters inside regex patterns, but for this to be a valid regex outside of our implementation,
    // we have to make sure that our delimiter is correctly escaped. Or every other engine would fail.
    if (pattern.match(/(^|[^\\])\//)) {
        return null;
    }

    // Now we need to actually unescape the slash delimiters, because JS doesn't care about delimiters
    pattern = pattern.replace('\\/', '/');

    // Then we return the regex. If it fails, it was invalid syntax.
    try {
        return new RegExp(pattern, flags);
    } catch (e) {
        return null;
    }
}

function parseDecorators(content) {
    /**
     * Check if the decorator is known
     * @param {string} data string to check
     * @returns {boolean} true if the decorator is known
    */
    const isKnownDecorator = (data) => {
        if (data.startsWith('@@@')) {
            data = data.substring(1);
        }

        for (let i = 0; i < KNOWN_DECORATORS.length; i++) {
            if (data.startsWith(KNOWN_DECORATORS[i])) {
                return true;
            }
        }
        return false;
    };

    if (content.startsWith('@@')) {
        let newContent = content;
        const splited = content.split('\n');
        let decorators = [];
        let fallbacked = false;

        for (let i = 0; i < splited.length; i++) {
            if (splited[i].startsWith('@@')) {
                if (splited[i].startsWith('@@@') && !fallbacked) {
                    continue;
                }

                if (isKnownDecorator(splited[i])) {
                    decorators.push(splited[i].startsWith('@@@') ? splited[i].substring(1) : splited[i]);
                    fallbacked = false;
                }
                else {
                    fallbacked = true;
                }
            } else {
                newContent = splited.slice(i).join('\n');
                break;
            }
        }
        return [decorators, newContent];
    }

    return [[], content];

}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function scanWorldInfo({
    entries, prepared = false, chat, messageCount = chat.length, globalScanData, maxContext, settings, chat_metadata,
    filename, tags, getTokenCountAsync, getStringHash, substituteParams, onOverflow,
}) {
    const {
        world_info_depth = 2, world_info_case_sensitive, world_info_match_whole_words,
        world_info_use_group_scoring, world_info_budget = 25, world_info_budget_cap,
        world_info_max_recursion_steps, world_info_overflow_alert, world_info_recursive,
        world_info_min_activations, world_info_min_activations_depth_max,
    } = settings;
    // Linked chats already have Tavern’s sorted entries with decorators and stable hashes.
    const sortedEntries = prepared ? entries : entries.map(entry => {
        const [decorators, content] = parseDecorators(entry.content || '');
        const row = { ...entry, decorators, content };
        return { ...row, hash: getStringHash(JSON.stringify(row)) };
    }).sort(sortFn);

    class WorldInfoBuffer {
        #globalScanData = null;

        #depthBuffer = [];

        #recurseBuffer = [];

        #skew = 0;

        constructor(messages, globalScanData) {
            this.#initDepthBuffer(messages);
            this.#globalScanData = globalScanData;
        }

        #initDepthBuffer(messages) {
            for (let depth = 0; depth < MAX_SCAN_DEPTH; depth++) {
                if (messages[depth]) {
                    this.#depthBuffer[depth] = messages[depth].trim();
                }
                // break if last message is reached
                if (depth === messages.length - 1) {
                    break;
                }
            }
        }

        #transformString(str, entry) {
            const caseSensitive = entry.caseSensitive ?? world_info_case_sensitive;
            return caseSensitive ? str : str.toLowerCase();
        }

        get(entry, scanState) {
            let depth = entry.scanDepth ?? this.getDepth();
            if (depth <= 0) {
                return '';
            }

            if (depth > MAX_SCAN_DEPTH) {
                depth = MAX_SCAN_DEPTH;
            }

            const MATCHER = '\x01';
            const JOINER = '\n' + MATCHER;
            let result = MATCHER + this.#depthBuffer.slice(0, depth).join(JOINER);

            if (entry.matchPersonaDescription && this.#globalScanData.personaDescription) {
                result += JOINER + this.#globalScanData.personaDescription;
            }
            if (entry.matchCharacterDescription && this.#globalScanData.characterDescription) {
                result += JOINER + this.#globalScanData.characterDescription;
            }
            if (entry.matchCharacterPersonality && this.#globalScanData.characterPersonality) {
                result += JOINER + this.#globalScanData.characterPersonality;
            }
            if (entry.matchCharacterDepthPrompt && this.#globalScanData.characterDepthPrompt) {
                result += JOINER + this.#globalScanData.characterDepthPrompt;
            }
            if (entry.matchScenario && this.#globalScanData.scenario) {
                result += JOINER + this.#globalScanData.scenario;
            }
            if (entry.matchCreatorNotes && this.#globalScanData.creatorNotes) {
                result += JOINER + this.#globalScanData.creatorNotes;
            }

            // Min activations should not include the recursion buffer
            if (this.#recurseBuffer.length > 0 && scanState !== scan_state.MIN_ACTIVATIONS) {
                result += JOINER + this.#recurseBuffer.join(JOINER);
            }

            return result;
        }

        matchKeys(haystack, needle, entry) {
            // If the needle is a regex, we do regex pattern matching and override all the other options
            const keyRegex = parseRegexFromString(needle);
            if (keyRegex) {
                return keyRegex.test(haystack);
            }

            // Otherwise we do normal matching of plaintext with the chosen entry settings
            haystack = this.#transformString(haystack, entry);
            const transformedString = this.#transformString(needle, entry);
            const matchWholeWords = entry.matchWholeWords ?? world_info_match_whole_words;

            if (matchWholeWords) {
                const keyWords = transformedString.split(/\s+/);

                if (keyWords.length > 1) {
                    return haystack.includes(transformedString);
                }
                else {
                    // Use custom boundaries to include punctuation and other non-alphanumeric characters
                    const regex = new RegExp(`(?:^|\\W)(${escapeRegex(transformedString)})(?:$|\\W)`);
                    if (regex.test(haystack)) {
                        return true;
                    }
                }
            } else {
                return haystack.includes(transformedString);
            }

            return false;
        }

        addRecurse(message) {
            this.#recurseBuffer.push(message);
        }

        hasRecurse() {
            return this.#recurseBuffer.length > 0;
        }

        advanceScan() {
            this.#skew++;
        }

        getDepth() {
            return world_info_depth + this.#skew;
        }

        getScore(entry, scanState) {
            const bufferState = this.get(entry, scanState);
            let numberOfPrimaryKeys = 0;
            let numberOfSecondaryKeys = 0;
            let primaryScore = 0;
            let secondaryScore = 0;

            // Increment score for every key found in the buffer
            if (Array.isArray(entry.key)) {
                numberOfPrimaryKeys = entry.key.length;
                for (const key of entry.key) {
                    if (this.matchKeys(bufferState, key, entry)) {
                        primaryScore++;
                    }
                }
            }

            // Increment score for every secondary key found in the buffer
            if (Array.isArray(entry.keysecondary)) {
                numberOfSecondaryKeys = entry.keysecondary.length;
                for (const key of entry.keysecondary) {
                    if (this.matchKeys(bufferState, key, entry)) {
                        secondaryScore++;
                    }
                }
            }

            // No keys == no score
            if (!numberOfPrimaryKeys) {
                return 0;
            }

            // Only positive logic influences the score
            if (numberOfSecondaryKeys > 0) {
                switch (entry.selectiveLogic) {
                    // AND_ANY: Add both scores
                    case world_info_logic.AND_ANY:
                        return primaryScore + secondaryScore;
                    // AND_ALL: Add both scores if all secondary keys are found, otherwise only primary score
                    case world_info_logic.AND_ALL:
                        return secondaryScore === numberOfSecondaryKeys ? primaryScore + secondaryScore : primaryScore;
                }
            }

            return primaryScore;
        }
    }

    class WorldInfoTimedEffects {
        #entries = [];

        #buffer = {
            'sticky': [],
            'cooldown': [],
            'delay': [],
        };

        #onEnded = {
            'sticky': (entry) => {
                if (!entry.cooldown) {
                    return;
                }

                const key = this.#getEntryKey(entry);
                const effect = this.#getEntryTimedEffect('cooldown', entry, true);
                chat_metadata.timedWorldInfo.cooldown[key] = effect;

                // Set the cooldown immediately for this evaluation
                this.#buffer.cooldown.push(entry);
            },

            'cooldown': () => { },

            'delay': () => { },
        };

        constructor(entries) {
            this.#entries = entries;
            this.#ensureChatMetadata();
        }

        #ensureChatMetadata() {
            if (!chat_metadata.timedWorldInfo) {
                chat_metadata.timedWorldInfo = {};
            }

            ['sticky', 'cooldown'].forEach(type => {
                // Ensure the property exists and is an object
                if (!chat_metadata.timedWorldInfo[type] || typeof chat_metadata.timedWorldInfo[type] !== 'object') {
                    chat_metadata.timedWorldInfo[type] = {};
                }

                // Clean up invalid entries
                Object.entries(chat_metadata.timedWorldInfo[type]).forEach(([key, value]) => {
                    if (!value || typeof value !== 'object') {
                        delete chat_metadata.timedWorldInfo[type][key];
                    }
                });
            });
        }

        #getEntryHash(entry) {
            return entry.hash;
        }

        #getEntryKey(entry) {
            return `${entry.world}.${entry.uid}`;
        }

        #getEntryTimedEffect(type, entry, isProtected) {
            return {
                hash: this.#getEntryHash(entry),
                start: messageCount,
                end: messageCount + Number(entry[type]),
                protected: !!isProtected,
            };
        }

        #checkTimedEffectOfType(type, buffer, onEnded) {
            const effects = Object.entries(chat_metadata.timedWorldInfo[type]);
            for (const [key, value] of effects) {
                const entry = this.#entries.find(x => String(this.#getEntryHash(x)) === String(value.hash));

                if (messageCount <= Number(value.start) && !value.protected) {
                    delete chat_metadata.timedWorldInfo[type][key];
                    continue;
                }

                // Missing entries (they could be from another character's lorebook)
                if (!entry) {
                    if (messageCount >= Number(value.end)) {
                        delete chat_metadata.timedWorldInfo[type][key];
                    }
                    continue;
                }

                // Ignore invalid entries (not configured for timed effects)
                if (!entry[type]) {
                    delete chat_metadata.timedWorldInfo[type][key];
                    continue;
                }

                if (messageCount >= Number(value.end)) {
                    delete chat_metadata.timedWorldInfo[type][key];
                    if (typeof onEnded === 'function') {
                        onEnded(entry);
                    }
                    continue;
                }

                buffer.push(entry);
            }
        }

        #checkDelayEffect(buffer) {
            for (const entry of this.#entries) {
                if (!entry.delay) {
                    continue;
                }

                if (messageCount < entry.delay) {
                    buffer.push(entry);
                }
            }
        }

        checkTimedEffects() {
            this.#checkTimedEffectOfType('sticky', this.#buffer.sticky, this.#onEnded.sticky);
            this.#checkTimedEffectOfType('cooldown', this.#buffer.cooldown, this.#onEnded.cooldown);
            this.#checkDelayEffect(this.#buffer.delay);
        }

        #setTimedEffectOfType(type, entry) {
            // Skip if entry does not have the type (sticky or cooldown)
            if (!entry[type]) {
                return;
            }

            const key = this.#getEntryKey(entry);

            if (!chat_metadata.timedWorldInfo[type][key]) {
                const effect = this.#getEntryTimedEffect(type, entry, false);
                chat_metadata.timedWorldInfo[type][key] = effect;
            }
        }

        setTimedEffects(activatedEntries) {
            for (const entry of activatedEntries) {
                this.#setTimedEffectOfType('sticky', entry);
                this.#setTimedEffectOfType('cooldown', entry);
            }
        }

        isValidEffectType(type) {
            return typeof type === 'string' && ['sticky', 'cooldown', 'delay'].includes(type.trim().toLowerCase());
        }

        isEffectActive(type, entry) {
            if (!this.isValidEffectType(type)) {
                return false;
            }

            return this.#buffer[type]?.some(x => this.#getEntryHash(x) === this.#getEntryHash(entry)) ?? false;
        }

        cleanUp() {
            for (const buffer of Object.values(this.#buffer)) {
                buffer.splice(0, buffer.length);
            }
        }
    }
    function filterGroupsByScoring(groups, buffer, removeEntry, scanState, hasStickyMap) {
        for (const [key, group] of Object.entries(groups)) {
            // Group scoring is disabled both globally and for the group entries
            if (!world_info_use_group_scoring && !group.some(x => x.useGroupScoring)) {
                continue;
            }

            // If the group has any sticky entries, the rest are already removed by the timed effects filter
            const hasAnySticky = hasStickyMap.get(key);
            if (hasAnySticky) {
                continue;
            }

            const scores = group.map(entry => buffer.getScore(entry, scanState));
            const maxScore = Math.max(...scores);

            for (let i = 0; i < group.length; i++) {
                const isScored = group[i].useGroupScoring ?? world_info_use_group_scoring;

                if (!isScored) {
                    continue;
                }

                if (scores[i] < maxScore) {
                    removeEntry(group[i]);
                    group.splice(i, 1);
                    scores.splice(i, 1);
                    i--;
                }
            }
        }
    }

    function filterGroupsByTimedEffects(groups, timedEffects, removeEntry) {
        const hasStickyMap = new Map();

        for (const [key, group] of Object.entries(groups)) {
            hasStickyMap.set(key, false);

            // If the group has any sticky entries, leave only the sticky entries
            const stickyEntries = group.filter(x => timedEffects.isEffectActive('sticky', x));
            if (stickyEntries.length) {
                for (const entry of group) {
                    if (stickyEntries.includes(entry)) {
                        continue;
                    }

                    removeEntry(entry);
                }

                hasStickyMap.set(key, true);
            }

            // It should not be possible for an entry on cooldown/delay to event get into the grouping phase but @Wolfsblvt told me to leave it here.
            const cooldownEntries = group.filter(x => timedEffects.isEffectActive('cooldown', x));
            if (cooldownEntries.length) {
                for (const entry of cooldownEntries) {
                    removeEntry(entry);
                }
            }

            const delayEntries = group.filter(x => timedEffects.isEffectActive('delay', x));
            if (delayEntries.length) {
                for (const entry of delayEntries) {
                    removeEntry(entry);
                }
            }
        }

        return hasStickyMap;
    }

    function filterByInclusionGroups(newEntries, allActivatedEntries, buffer, scanState, timedEffects) {
        const grouped = newEntries.filter(x => x.group).reduce((acc, item) => {
            item.group.split(/,\s*/).filter(x => x).forEach(group => {
                if (!acc[group]) {
                    acc[group] = [];
                }
                acc[group].push(item);
            });
            return acc;
        }, Object.create(null));

        if (Object.keys(grouped).length === 0) {
            return;
        }

        const removeEntry = (entry) => {
            const at = newEntries.indexOf(entry);
            if (at >= 0) newEntries.splice(at, 1);
        };
        function removeAllBut(group, chosen) {
            for (const entry of group) {
                if (entry === chosen) {
                    continue;
                }

                removeEntry(entry);
            }
        }

        const hasStickyMap = filterGroupsByTimedEffects(grouped, timedEffects, removeEntry);
        filterGroupsByScoring(grouped, buffer, removeEntry, scanState, hasStickyMap);

        for (const [key, group] of Object.entries(grouped)) {
            // If the group has any sticky entries, the rest are already removed by the timed effects filter
            const hasAnySticky = hasStickyMap.get(key);
            if (hasAnySticky) {
                continue;
            }

            if (Array.from(allActivatedEntries.values()).some(x => x.group === key)) {
                // We need to forcefully deactivate all other entries in the group
                removeAllBut(group, null);
                continue;
            }

            if (!Array.isArray(group) || group.length <= 1) {
                continue;
            }

            // Check for group prio
            const prios = group.filter(x => x.groupOverride).sort(sortFn);
            if (prios.length) {
                removeAllBut(group, prios[0]);
                continue;
            }

            // Do weighted random using entry's weight
            const totalWeight = group.reduce((acc, item) => acc + (item.groupWeight ?? DEFAULT_WEIGHT), 0);
            const rollValue = Math.random() * totalWeight;
            let currentWeight = 0;
            let winner = null;

            for (const entry of group) {
                currentWeight += (entry.groupWeight ?? DEFAULT_WEIGHT);

                if (rollValue <= currentWeight) {
                    winner = entry;
                    break;
                }
            }

            if (!winner) {
                continue;
            }

            // Remove every group item from newEntries but the winner
            removeAllBut(group, winner);
        }
    }

    const buffer = new WorldInfoBuffer(chat, globalScanData);
    /** @type {scan_state} */
    let scanState = scan_state.INITIAL;
    let token_budget_overflowed = false;
    let count = 0;
    let allActivatedEntries = new Map();
    let failedProbabilityChecks = new Set();
    let allActivatedText = '';

    let budget = Math.round(world_info_budget * maxContext / 100) || 1;

    if (world_info_budget_cap > 0 && budget > world_info_budget_cap) {
        budget = world_info_budget_cap;
    }

    const timedEffects = new WorldInfoTimedEffects(sortedEntries);

    timedEffects.checkTimedEffects();

    if (sortedEntries.length === 0) {
        return { worldInfoBefore: '', worldInfoAfter: '', WIDepthEntries: [], EMEntries: [], ANBeforeEntries: [], ANAfterEntries: [], outletEntries: {}, allActivatedEntries: new Set() };
    }

    /** @type {number[]} Represents the delay levels for entries that are delayed until recursion */
    const availableRecursionDelayLevels = [...new Set(sortedEntries
        .filter(entry => entry.delayUntilRecursion)
        .map(entry => entry.delayUntilRecursion === true ? 1 : entry.delayUntilRecursion),
    )].sort((a, b) => a - b);
    // Already preset with the first level
    let currentRecursionDelayLevel = availableRecursionDelayLevels.shift() ?? 0;

    while (scanState) {
        //if world_info_max_recursion_steps is non-zero min activations are disabled, and vice versa
        if (world_info_max_recursion_steps && world_info_max_recursion_steps <= count) {
            break;
        }

        // Track how many times the loop has run. May be useful for debugging.
        count++;

        // Until decided otherwise, we set the loop to stop scanning after this
        let nextScanState = scan_state.NONE;

        // Loop and find all entries that can activate here
        let activatedNow = new Set();

        for (const entry of sortedEntries) {
            // Already processed, considered and then skipped entries should still be skipped
            if (failedProbabilityChecks.has(entry) || allActivatedEntries.has(`${entry.world}.${entry.uid}`)) {
                continue;
            }

            if (entry.disable == true) {
                continue;
            }

            // Check for generation type trigger filter
            if (Array.isArray(entry.triggers) && entry.triggers.length > 0) {
                const isTriggered = entry.triggers.includes(globalScanData.trigger);
                if (!isTriggered) {
                    continue;
                }
            }

            // Check if this entry applies to the character or if it's excluded
            if (entry.characterFilter && entry.characterFilter?.names?.length > 0) {
                const nameIncluded = entry.characterFilter.names.includes(filename);
                const filtered = entry.characterFilter.isExclude ? nameIncluded : !nameIncluded;

                if (filtered) {
                    continue;
                }
            }

            if (entry.characterFilter && entry.characterFilter?.tags?.length > 0) {
                if (filename && Array.isArray(tags)) {
                    const included = tags.some(tag => entry.characterFilter.tags.includes(tag));
                    if (entry.characterFilter.isExclude ? included : !included) continue;
                }
            }

            const isSticky = timedEffects.isEffectActive('sticky', entry);
            const isCooldown = timedEffects.isEffectActive('cooldown', entry);
            const isDelay = timedEffects.isEffectActive('delay', entry);

            if (isDelay) {
                continue;
            }

            if (isCooldown && !isSticky) {
                continue;
            }

            // Only use checks for recursion flags if the scan step was activated by recursion
            if (scanState !== scan_state.RECURSION && entry.delayUntilRecursion && !isSticky) {
                continue;
            }

            if (scanState === scan_state.RECURSION && entry.delayUntilRecursion && entry.delayUntilRecursion > currentRecursionDelayLevel && !isSticky) {
                continue;
            }

            if (scanState === scan_state.RECURSION && world_info_recursive && entry.excludeRecursion && !isSticky) {
                continue;
            }

            if (entry.decorators.includes('@@activate')) {
                activatedNow.add(entry);
                continue;
            }

            if (entry.decorators.includes('@@dont_activate')) {
                continue;
            }

            // Now do checks for immediate activations
            if (entry.constant) {
                activatedNow.add(entry);
                continue;
            }

            if (isSticky) {
                activatedNow.add(entry);
                continue;
            }

            if (!Array.isArray(entry.key) || !entry.key.length) {
                continue;
            }

            // Cache the text to scan before the loop, it won't change its content
            const textToScan = buffer.get(entry, scanState);

            // PRIMARY KEYWORDS
            let primaryKeyMatch = entry.key.find(key => {
                const substituted = substituteParams(key);
                return substituted && buffer.matchKeys(textToScan, substituted.trim(), entry);
            });

            if (!primaryKeyMatch) {
                continue;
            }

            const hasSecondaryKeywords = (
                entry.selective && //all entries are selective now
                Array.isArray(entry.keysecondary) && //always true
                entry.keysecondary.length //ignore empties
            );

            if (!hasSecondaryKeywords) {
                // Handle cases where secondary is empty

                activatedNow.add(entry);
                continue;
            }

            // SECONDARY KEYWORDS
            const selectiveLogic = entry.selectiveLogic ?? 0; // If selectiveLogic isn't found, assume it's AND, only do this once per entry

            /** @type {() => boolean} */
            function matchSecondaryKeys() {
                let hasAnyMatch = false;
                let hasAllMatch = true;
                for (let keysecondary of entry.keysecondary) {
                    const secondarySubstituted = substituteParams(keysecondary);
                    const hasSecondaryMatch = secondarySubstituted && buffer.matchKeys(textToScan, secondarySubstituted.trim(), entry);

                    if (hasSecondaryMatch) hasAnyMatch = true;
                    if (!hasSecondaryMatch) hasAllMatch = false;

                    // Simplified AND ANY / NOT ALL if statement. (Proper fix for PR#1356 by Bronya)
                    // If AND ANY logic and the main checks pass OR if NOT ALL logic and the main checks do not pass
                    if (selectiveLogic === world_info_logic.AND_ANY && hasSecondaryMatch) {
                        return true;
                    }
                    if (selectiveLogic === world_info_logic.NOT_ALL && !hasSecondaryMatch) {
                        return true;
                    }
                }

                // Handle NOT ANY logic
                if (selectiveLogic === world_info_logic.NOT_ANY && !hasAnyMatch) {
                    return true;
                }

                // Handle AND ALL logic
                if (selectiveLogic === world_info_logic.AND_ALL && hasAllMatch) {
                    return true;
                }

                return false;
            }

            const matched = matchSecondaryKeys();
            if (!matched) {
                continue;
            }

            activatedNow.add(entry);
            continue;
        }

        // Sort the entries for the probability and the budget limit checks
        const newEntries = [...activatedNow]
            .sort((a, b) => {
                const isASticky = timedEffects.isEffectActive('sticky', a) ? 1 : 0;
                const isBSticky = timedEffects.isEffectActive('sticky', b) ? 1 : 0;
                return isBSticky - isASticky || sortedEntries.indexOf(a) - sortedEntries.indexOf(b);
            });

        let newContent = '';
        const textToScanTokens = await getTokenCountAsync(allActivatedText);

        filterByInclusionGroups(newEntries, allActivatedEntries, buffer, scanState, timedEffects);

        let ignoresBudget = newEntries.filter(e => e.ignoreBudget).length;

        for (const entry of newEntries) {
            ignoresBudget -= (entry.ignoreBudget ? 1 : 0);
            if (token_budget_overflowed && !entry.ignoreBudget) {
                if (ignoresBudget > 0) {
                    continue;
                }
                break;
            }

            function verifyProbability() {
                // If we don't need to roll, it's always true
                if (!entry.useProbability || entry.probability === 100) {
                    return true;
                }

                const isSticky = timedEffects.isEffectActive('sticky', entry);
                if (isSticky) {
                    return true;
                }

                const rollValue = Math.random() * 100;
                if (rollValue <= entry.probability) {
                    return true;
                }

                failedProbabilityChecks.add(entry);
                return false;
            }

            const success = verifyProbability();
            if (!success) {
                continue;
            }

            // Substitute macros inline, for both this checking and also future processing
            entry.content = substituteParams(entry.content);
            newContent += `${entry.content}\n`;

            if (!entry.ignoreBudget && (textToScanTokens + (await getTokenCountAsync(newContent))) >= budget) {
                if (!token_budget_overflowed) {
                    if (world_info_overflow_alert) {
                        onOverflow?.(allActivatedEntries.size);
                    }
                    token_budget_overflowed = true;
                }
                continue;
            }

            allActivatedEntries.set(`${entry.world}.${entry.uid}`, entry);
        }

        const successfulNewEntries = newEntries.filter(x => !failedProbabilityChecks.has(x));
        const successfulNewEntriesForRecursion = successfulNewEntries.filter(x => !x.preventRecursion);

        // After processing and rolling entries is done, see if we should continue with normal recursion
        if (world_info_recursive && !token_budget_overflowed && successfulNewEntriesForRecursion.length) {
            nextScanState = scan_state.RECURSION;
        }

        // If we are inside min activations scan, and we have recursive buffer, we should do a recursive scan before increasing the buffer again
        // There might be recurse-trigger-able entries that match the buffer, so we need to check that
        if (world_info_recursive && !token_budget_overflowed && scanState === scan_state.MIN_ACTIVATIONS && buffer.hasRecurse()) {
            nextScanState = scan_state.RECURSION;
        }

        // If scanning is planned to stop, but min activations is set and not satisfied, check if we should continue
        const minActivationsNotSatisfied = world_info_min_activations > 0 && (allActivatedEntries.size < world_info_min_activations);
        if (!nextScanState && !token_budget_overflowed && minActivationsNotSatisfied) {
            let over_max = (
                world_info_min_activations_depth_max > 0 &&
                buffer.getDepth() > world_info_min_activations_depth_max
            ) || (buffer.getDepth() > chat.length);

            if (!over_max) {
                nextScanState = scan_state.MIN_ACTIVATIONS; // loop

                buffer.advanceScan();
            }
        }

        // If the scan is done, but we still have open "delay until recursion" levels, we should continue with the next one
        if (nextScanState === scan_state.NONE && availableRecursionDelayLevels.length) {
            nextScanState = scan_state.RECURSION;
            currentRecursionDelayLevel = availableRecursionDelayLevels.shift();
        }

        // Final check if we should really continue scan, and extend the current WI recurse buffer
        scanState = nextScanState;
        if (scanState) {
            const text = successfulNewEntriesForRecursion
                .map(x => x.content).join('\n');
            if (text) {
                buffer.addRecurse(text);
                allActivatedText = (text + '\n' + allActivatedText);
            }
        }
    }
    // Forward-sorted list of entries for joining
    const WIBeforeEntries = [];
    const WIAfterEntries = [];
    const EMEntries = [];
    const ANTopEntries = [];
    const ANBottomEntries = [];
    const WIDepthEntries = [];
    /** @type {{[key: string]: string[]}} */
    const WIOutletEntries = Object.create(null);

    // Appends from insertion order 999 to 1. Use unshift for this purpose
    // TODO (kingbri): Change to use WI Anchor positioning instead of separate top/bottom arrays
    [...allActivatedEntries.values()].sort(sortFn).forEach((entry) => {
        const content = entry.content;

        if (!content) {
            return;
        }

        switch (entry.position) {
            case world_info_position.before:
                WIBeforeEntries.unshift(content);
                break;
            case world_info_position.after:
                WIAfterEntries.unshift(content);
                break;
            case world_info_position.EMTop:
                EMEntries.unshift(
                    { position: wi_anchor_position.before, content: content },
                );
                break;
            case world_info_position.EMBottom:
                EMEntries.unshift(
                    { position: wi_anchor_position.after, content: content },
                );
                break;
            case world_info_position.ANTop:
                ANTopEntries.unshift(content);
                break;
            case world_info_position.ANBottom:
                ANBottomEntries.unshift(content);
                break;
            case world_info_position.atDepth: {
                const existingDepthIndex = WIDepthEntries.findIndex((e) => e.depth === (entry.depth ?? DEFAULT_DEPTH) && e.role === (entry.role ?? 0));
                if (existingDepthIndex !== -1) {
                    WIDepthEntries[existingDepthIndex].entries.unshift(content);
                } else {
                    WIDepthEntries.push({
                        depth: entry.depth,
                        entries: [content],
                        role: entry.role ?? 0,
                    });
                }
                break;
            }
            case world_info_position.outlet: {
                if (!entry.outletName) {
                    break;
                }
                if (Array.isArray(WIOutletEntries[entry.outletName])) {
                    WIOutletEntries[entry.outletName].push(content);
                } else {
                    WIOutletEntries[entry.outletName] = [content];
                }
                break;
            }
            default:
                break;
        }
    });

    const worldInfoBefore = WIBeforeEntries.length ? WIBeforeEntries.join('\n') : '';
    const worldInfoAfter = WIAfterEntries.length ? WIAfterEntries.join('\n') : '';

    timedEffects.setTimedEffects(Array.from(allActivatedEntries.values()));
    timedEffects.cleanUp();

    return { worldInfoBefore, worldInfoAfter, EMEntries, WIDepthEntries, ANBeforeEntries: ANTopEntries, ANAfterEntries: ANBottomEntries, outletEntries: WIOutletEntries, allActivatedEntries: new Set(allActivatedEntries.values()) };
}

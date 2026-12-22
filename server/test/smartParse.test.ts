import { describe, expect, it } from 'vitest';
import { PersonMatcher, SmartParseRow, planSmartParse } from '../src/lib/calendarMatching';

// The Smart parse button: events already on the calendar given to the people
// their titles name. Only people and colour change, and nothing is deleted.

const people: PersonMatcher[] = [
    { id: 'anne', name: 'Anne Martin', color: '#16a34a' },
    { id: 'tom', name: 'Tom', color: '#2563EB', aliases: ['Tommy'] },
];

const row = (over: Partial<SmartParseRow>): SmartParseRow => ({
    id: 'r1',
    title: '',
    description: null,
    start_time: '2027-01-05T10:00:00.000Z',
    color: '#DC4A60',
    family_member_ids: [],
    subscription_id: null,
    members_set_by_hand: false,
    ...over,
});

describe('planSmartParse', () => {
    it('gives an event to the people it names, in the colour of the first', () => {
        const plan = planSmartParse([row({ title: 'Anne and Tommy, dentist' })], people);
        expect(plan.changes).toHaveLength(1);
        expect(plan.changes[0].memberIds).toEqual(['anne', 'tom']);
        expect(plan.changes[0].nextColor).toBe('#16A34A');
        expect(plan.shared).toBe(1);
        expect(plan.byMember.find((m) => m.memberId === 'tom')?.count).toBe(1);
    });

    it('leaves an event that names no one as it is', () => {
        const plan = planSmartParse([row({ title: 'Plumber', family_member_ids: ['tom'] })], people);
        expect(plan.changes).toHaveLength(0);
        expect(plan.unmatched).toBe(1);
    });

    it('does not list an event that is already right', () => {
        const plan = planSmartParse([row({ title: 'Tom football', color: '#2563eb', family_member_ids: ['tom'] })], people);
        expect(plan.changes).toHaveLength(0);
        expect(plan.matched).toBe(1);
    });

    it('leaves followed events chosen by hand alone unless asked', () => {
        const rows = [row({ title: 'Anne yoga', subscription_id: 's1', members_set_by_hand: true, family_member_ids: ['tom'] })];
        const plan = planSmartParse(rows, people);
        expect(plan.changes).toHaveLength(0);
        expect(plan.skippedByHand).toBe(1);
        const forced = planSmartParse(rows, people, { includeHandSet: true });
        expect(forced.changes.map((c) => c.memberIds)).toEqual([['anne']]);
        expect(forced.changes[0].setByHand).toBe(true);
    });

    it('leaves out the events the family unticked', () => {
        const rows = [row({ id: 'a', title: 'Anne' }), row({ id: 'b', title: 'Tom' })];
        const plan = planSmartParse(rows, people, { excludeIds: ['a'] });
        expect(plan.changes.map((c) => c.id)).toEqual(['b']);
    });

    it('only looks for the people chosen', () => {
        const plan = planSmartParse([row({ title: 'Anne and Tom' })], people.filter((p) => p.id === 'tom'));
        expect(plan.changes[0].memberIds).toEqual(['tom']);
    });
});

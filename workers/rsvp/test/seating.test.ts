import { describe, it, expect } from 'vitest';
import { planSeating, searchSeats, type SeatRow } from '../src/lib/seating';

const pairs = [
  { nickname: 'lupe', formal: 'guadalupe' },
  { nickname: 'lupita', formal: 'guadalupe' },
  { nickname: 'chuy', formal: 'jesus' },
];
const seat = (sid: string, name: string, hh: number, label: string, table: string, full: string | null = name): SeatRow => ({
  sheet_guest_id: sid, display_name: name, full_name: full, household_id: hh, label, table_name: table,
  table_shape: table === 'Sweetheart' ? 'Sweetheart' : 'Round',
});
const rows = [
  seat('1', 'Jamal Bustos', 1, 'Jamal & Gabriela', 'Sweetheart'),
  seat('2', 'Gabriela Pedraza', 1, 'Jamal & Gabriela', 'Sweetheart'),
  seat('35', 'Raul Sanchez', 18, 'The Sanchez Family', 'Table 2'),
  seat('75', 'Alexiz Sanchez', 34, 'The Sanchez Family', 'Table 1'),
  seat('209', 'Ariana Solano', 117, 'Ariana Solano', 'Table 14'),
  seat('209-P', 'Lupita', 117, 'Ariana Solano', 'Table 14', ''),
  seat('88', 'Oscar Treviño', 42, 'The Treviños', 'Table 12'),
  seat('172', 'Dr. Tricia Alleyne', 95, 'Dr. Tricia Alleyne', 'Table 13'),
  seat('172-P', 'Guest of Dr. Tricia Alleyne', 95, 'Dr. Tricia Alleyne', 'Table 13', ''),
  seat('120', 'Molly Brong', 61, 'Molly Brong', 'Table 13'),
  seat('300', 'Jesus Ramos', 200, 'Ramos', 'Table 2'),
];
const found = (q: string) => {
  const r = searchSeats(q, rows, pairs);
  if (r.status !== 'found') throw new Error(`${q}: ${r.status}`);
  return r.households;
};

describe('searchSeats', () => {
  it('splits a shared last name into both households', () => {
    expect(found('Sanchez').map((h) => h.members[0].name)).toEqual(['Raul Sanchez', 'Alexiz Sanchez']);
  });
  it('matches nicknames, including siblings of the same formal name', () => {
    expect(found('Lupe')[0].label).toBe('Ariana Solano');
    expect(found('chuy')[0].members[0].name).toBe('Jesus Ramos');
  });
  it('ignores accents and tolerates one typo', () => {
    expect(found('oscar trevino')[0].tables[0].name).toBe('Table 12');
    expect(found('Brongg')[0].label).toBe('Molly Brong');
  });
  it('finds a Guest-of seat through the host and lists tablemates outside the household', () => {
    const [hh] = found('Tricia Alleyne');
    expect(hh.members.map((m) => m.name)).toEqual(['Dr. Tricia Alleyne', 'Guest of Dr. Tricia Alleyne']);
    expect(hh.tables).toEqual([{ name: 'Table 13', number: 13, tablemates: ['Molly Brong'] }]);
  });
  it('gives the sweetheart table number 0 and no tablemates', () => {
    expect(found('Jamal')[0].tables).toEqual([{ name: 'Sweetheart', number: 0, tablemates: [] }]);
  });
  it('handles none, too short and too many', () => {
    expect(searchSeats('Zzyzx', rows, pairs).status).toBe('none');
    expect(searchSeats(' a. ', rows, pairs).status).toBe('too_many');
    const many = Array.from({ length: 9 }, (_, i) => seat(`9${i}`, `Ana Garza${i}`, 500 + i, 'x', 'Table 3'));
    expect(searchSeats('Ana', many, pairs).status).toBe('too_many');
  });
});

describe('planSeating', () => {
  const table = (no: number, name: string, capacity = 10, shape = 'Round') => ({ table_no: no, name, capacity, shape, x: 1, y: 2, notes: '' });
  const guests = [
    { sheet_guest_id: '1', full_name: 'A', household_id: 1, attending: 1 },
    { sheet_guest_id: '2', full_name: 'B', household_id: 1, attending: 1 },
    { sheet_guest_id: '3', full_name: 'C', household_id: 2, attending: 1 },
  ];

  it('rejects unknown keys, bad households, bad shapes and missing tables together', () => {
    const { diff, statements } = planSeating(
      [table(1, 'Table 1', 10, 'Square')],
      [
        { sheet_guest_id: '1', display_name: 'A', household_id: '67', table_no: 1 },
        { sheet_guest_id: '999', display_name: 'Z', household_id: 'HH001', table_no: 4 },
      ],
      [], [], guests
    );
    expect(statements).toEqual([]);
    expect(diff.errors.join('\n')).toMatch(/Square/);
    expect(diff.errors.join('\n')).toMatch(/must look like HH067/);
    expect(diff.errors.join('\n')).toMatch(/Table # 4 is not/);
    expect(diff.errors.at(-1)).toBe("Guest Keys not in the site's guest list: 999");
  });

  it('diffs against D1, warns without rejecting, and only touches seating tables', () => {
    const { diff, statements } = planSeating(
      [table(1, 'Table 1', 1), table(2, 'Table 2')],
      [
        { sheet_guest_id: '1', display_name: 'A', household_id: 'HH001', table_no: '1' },
        { sheet_guest_id: '2', display_name: 'B2', household_id: 'HH001', table_no: '1' },
      ],
      [{ table_no: 1, name: 'Table 1', capacity: 1, shape: 'Round', x: 1, y: 2, notes: null }],
      [
        { sheet_guest_id: '2', display_name: 'B', household_id: 1, table_no: 2 },
        { sheet_guest_id: '3', display_name: 'C', household_id: 2, table_no: 1 },
      ],
      guests
    );
    expect(diff.errors).toEqual([]);
    expect(diff.tablesChanged).toEqual([{ tableNo: 2, name: 'Table 2', change: 'added' }]);
    expect(diff.seatsAdded.map((s) => s.sheetGuestId)).toEqual(['1']);
    expect(diff.seatsMoved).toEqual([{ sheetGuestId: '2', name: 'B2', from: '#2', to: 'Table 1' }]);
    expect(diff.renamed).toEqual([{ sheetGuestId: '2', from: 'B', to: 'B2' }]);
    expect(diff.seatsRemoved.map((s) => s.sheetGuestId)).toEqual(['3']);
    expect(diff.overCapacity).toEqual([{ table: 'Table 1', capacity: 1, seated: 2 }]);
    expect(diff.attendingWithoutSeat).toEqual([{ sheetGuestId: '3', name: 'C' }]);
    expect(statements.every((s) => /^(DELETE FROM|INSERT INTO) (seat_assignments|seating_tables)\b/.test(s.sql))).toBe(true);
  });
});

// REPLAY FIXTURE (RN-OFFICE-010) — real public ledger records of 2027-01-02 (events -001..-003), trimmed to the fields the
// projection reads. Source: dispatch/ledger.json on rn-pilot/dispatch-001. Only what the ledger actually holds: no guessed end states.
export const REPLAY2_NOW = "2027-01-02T05:40:00Z";
export const REPLAY2_ENTRIES = [
 {
  "at": "2027-01-02T05:07:05.299Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270102-001",
  "taskId": "RN-OFFICE-009",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-02T05:07:11.317Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270102-002",
  "taskId": "RN101-ART-009",
  "kind": "svg-artwork"
 },
 {
  "at": "2027-01-02T05:07:23.410Z",
  "result": "failed",
  "seat": "MAYA",
  "eventId": "D-20270102-002",
  "taskId": "RN101-ART-009",
  "kind": "svg-artwork"
 },
 {
  "at": "2027-01-02T05:11:53.142Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270102-001",
  "taskId": "RN-OFFICE-009",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-02T05:27:16.333Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270102-003",
  "taskId": "RN101-ART-009",
  "kind": "svg-artwork"
 },
 {
  "at": "2027-01-02T05:28:18.466Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270102-003",
  "taskId": "RN101-ART-009",
  "kind": "svg-artwork"
 }
];

// REPLAY FIXTURE — real public records from 2027-01-01, trimmed to the fields the projection reads.
// Source: dispatch/ledger.json on rn-pilot/dispatch-001 (entries of that Taipei-UTC day, session/grant/note fields
// dropped) and duty/CLAUDE.json, duty/MAYA.json on rn-pilot/intake-001 (standing grants as issued). No comment text.
export const REPLAY_NOW = "2027-01-02T04:00:00Z";
export const REPLAY_ENTRIES = [
 {
  "at": "2027-01-01T08:23:19.520Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-001",
  "taskId": "RN101-ART-001",
  "kind": "character-design"
 },
 {
  "at": "2027-01-01T08:24:23.192Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-001",
  "taskId": "RN101-ART-001",
  "kind": "character-design"
 },
 {
  "at": "2027-01-01T11:26:50.950Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-002",
  "taskId": "RN-INFRA-014",
  "kind": "ack-smoke"
 },
 {
  "at": "2027-01-01T11:27:16.541Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-002",
  "taskId": "RN-INFRA-014",
  "kind": "ack-smoke"
 },
 {
  "at": "2027-01-01T11:28:48.942Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-003",
  "taskId": "RN-INFRA-013",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T11:30:11.851Z",
  "result": "failed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-003",
  "taskId": "RN-INFRA-013",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T11:44:34.810Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-004",
  "taskId": "RN-INFRA-013",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T11:46:09.385Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-004",
  "taskId": "RN-INFRA-013",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T11:58:01.561Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-005",
  "taskId": "RN-INFRA-015",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T11:59:16.638Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-005",
  "taskId": "RN-INFRA-015",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T12:32:24.054Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-006",
  "taskId": "RN101-ART-002",
  "kind": "svg-artwork"
 },
 {
  "at": "2027-01-01T12:33:17.844Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-006",
  "taskId": "RN101-ART-002",
  "kind": "svg-artwork"
 },
 {
  "at": "2027-01-01T12:34:49.919Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-007",
  "taskId": "RN101-ART-003",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T12:35:30.891Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-008",
  "taskId": "RN-OFFICE-003",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T12:36:02.500Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-007",
  "taskId": "RN101-ART-003",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T12:40:24.103Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-009",
  "taskId": "RN101-ART-004",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T12:42:23.346Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-009",
  "taskId": "RN101-ART-004",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T12:48:16.817Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-008",
  "taskId": "RN-OFFICE-003",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T13:10:18.448Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-011",
  "taskId": "RN101-ART-005",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:11:40.661Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-011",
  "taskId": "RN101-ART-005",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:12:42.515Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-012",
  "taskId": "RN101-ART-006",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:14:28.739Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-012",
  "taskId": "RN101-ART-006",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:15:26.095Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-013",
  "taskId": "RN101-ART-007",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:17:35.594Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-013",
  "taskId": "RN101-ART-007",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:18:29.747Z",
  "result": "claimed",
  "seat": "MAYA",
  "eventId": "D-20270101-014",
  "taskId": "RN101-ART-008",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:21:23.678Z",
  "result": "done",
  "seat": "MAYA",
  "eventId": "D-20270101-014",
  "taskId": "RN101-ART-008",
  "kind": "3d-scene"
 },
 {
  "at": "2027-01-01T13:23:31.681Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-015",
  "taskId": "RN-OFFICE-004",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T13:42:02.877Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-015",
  "taskId": "RN-OFFICE-004",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T13:52:07.401Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-016",
  "taskId": "RN-OFFICE-005",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T14:05:26.718Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-016",
  "taskId": "RN-OFFICE-005",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T14:12:27.521Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-017",
  "taskId": "RN-OFFICE-006",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T14:26:13.401Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-017",
  "taskId": "RN-OFFICE-006",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T14:32:17.182Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-018",
  "taskId": "RN-OFFICE-007",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T14:38:11.290Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-018",
  "taskId": "RN-OFFICE-007",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T15:01:08.737Z",
  "result": "claimed",
  "seat": "CLAUDE",
  "eventId": "D-20270101-019",
  "taskId": "RN-OFFICE-008",
  "kind": "dev-task"
 },
 {
  "at": "2027-01-01T15:10:54.330Z",
  "result": "done",
  "seat": "CLAUDE",
  "eventId": "D-20270101-019",
  "taskId": "RN-OFFICE-008",
  "kind": "dev-task"
 }
];
export const REPLAY_GRANTS = { CLAUDE: {"seat":"CLAUDE","approvedBy":"NOVA","approval":"8277137436","activates":"2027-01-01T12:17:26Z","expires":null,"kinds":["ack-smoke","dev-task"],"dailyTasks":20,"revoked":false,"mode":"standing","generation":"7dd936c53a49fa6b4131313152b97c2f"}, MAYA: {"seat":"MAYA","approvedBy":"NOVA","approval":"8273459174","activates":"2027-01-01T13:08:56Z","expires":null,"kinds":["character-design","interior-design","visual-assets","svg-artwork","3d-scene"],"dailyTasks":8,"revoked":false,"mode":"standing","generation":"a998ce61dacf88ef81dea20093311c45"} };

import { STORAGE_TTL } from './rules.js'

export const contacts = [
  { id: 'sara', name: 'Sara Khan', username: 'sara.khan', online: true, color: 'rose' },
  { id: 'umar', name: 'Umar Ashraf', username: 'umar.ashraf', online: true, color: 'blue' },
  { id: 'ahmed', name: 'Muhammad Ahmed', username: 'm.ahmed', online: false, color: 'violet' },
  { id: 'raheem', name: 'Raheem Wardag', username: 'r.wardag', online: false, color: 'amber' },
  { id: 'ayesha', name: 'Ayesha Malik', username: 'ayesha.m', online: true, color: 'mint' },
  { id: 'bilal', name: 'Bilal Qureshi', username: 'bilal.q', online: false, color: 'blue' },
  { id: 'sana', name: 'Sana Iqbal', username: 'sana.i', online: true, color: 'rose' },
  { id: 'hamza', name: 'Hamza Ali', username: 'hamza.ali', online: false, color: 'amber' },
  { id: 'maha', name: 'Maha Shah', username: 'maha.shah', online: true, color: 'violet' },
  { id: 'salman', name: 'Salman Raza', username: 'salman.r', online: false, color: 'mint' },
  { id: 'amira', name: 'Amira Noor', username: 'amira.noor', online: true, color: 'blue' },
  { id: 'saad', name: 'Saad Mir', username: 'saad.mir', online: false, color: 'violet' },
  { id: 'sadia', name: 'Sadia Riaz', username: 'sadia.riaz', online: true, color: 'rose' },
  { id: 'samina', name: 'Samina Ali', username: 'samina.ali', online: true, color: 'mint' },
]

export function createSeed() {
  const now = Date.now()
  const min = 60_000
  const time = offset => now - offset * min
  const text = (id, body, mine, at) => ({ id, kind: 'text', body, mine, at, delivery: 'Read' })
  const notes = new Blob(['SecureChat project brief\n\nReview one-to-one messaging, shared files and the mobile layout.\n'], { type: 'text/plain' })
  const checklist = new Blob(['SecureChat review checklist\n\n- Open a chat\n- Try light and dark mode\n- Test a local file transfer\n'], { type: 'text/plain' })
  const files = [
    { id: 'brief', name: 'Project brief.txt', blob: notes, size: notes.size, route: 'Direct', state: 'Completed', progress: 100 },
    { id: 'checklist', name: 'Review checklist.txt', blob: checklist, size: checklist.size, route: 'Stored', state: 'Completed', progress: 100, expiresAt: now + STORAGE_TTL - 3600000 },
    { id: 'wireframes', name: 'Early wireframes.zip', size: 8_300_000, route: 'Stored', state: 'Expired', progress: 100, expiresAt: now - min },
  ]
  const olderLines = [
    'I’ve been reviewing the conversation screens.',
    'Let’s make the file status visible next to the filename.',
    'That works. I’ll check how it looks on mobile.',
    'We should include a separate demo for offline files.',
    'I added that to the review checklist.',
    'Thanks, I’ll take another look this afternoon.',
  ]
  const history = olderLines.concat(olderLines, olderLines, olderLines, olderLines, olderLines)
    .map((body, index) => text('sara-old-' + index, body, index % 2 === 1, time(3300 - index * 20)))
  const sara = [
    ...history,
    text('sara-1', 'Hey Alex! I pulled together the notes from our review. Are we still on for tomorrow?', false, time(9)),
    text('sara-2', 'Yes, tomorrow works. Could you send me the latest brief before then?', true, time(8)),
    text('sara-3', 'Of course. Here’s the version with the updated scope.', false, time(6)),
    { id: 'sara-4', kind: 'file', fileId: 'brief', mine: false, at: time(5) },
    text('sara-5', 'Got it, thanks! I’ll go through it before we meet.', true, time(3)),
    text('sara-6', 'Perfect, let me know if you have any questions.', false, time(2)),
  ]
  const summaries = [
    ['umar', 'Can you take a look at the new screens?', 29, 2],
    ['ahmed', 'Sounds good. I’ll update the checklist.', 92, 0],
    ['raheem', 'Thanks for sharing the notes!', 280, 0],
    ['ayesha', 'I’ll send the final assets tomorrow.', 1460, 1],
  ]
  return {
    files,
    conversations: [
      { id: 'sara', contactId: 'sara', unread: 0, updatedAt: time(2), messages: sara, fileIds: files.map(file => file.id) },
      ...summaries.map(([id, body, offset, unread]) => ({
        id, contactId: id, unread, updatedAt: time(offset), messages: [text(id + '-1', body, false, time(offset))], fileIds: [],
      })),
    ],
  }
}


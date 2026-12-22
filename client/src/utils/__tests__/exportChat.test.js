import { describe, it, expect, vi } from 'vitest';

vi.mock('../../services/chatService', () => ({ default: {} }));
vi.mock('../decryptMessageIfNeeded', () => ({ decryptMessages: vi.fn() }));

const { chatAsText } = await import('../exportChat');

describe('chat export', () => {
  it('writes one line per message and never leaks deleted content', () => {
    const out = chatAsText([
      { createdAt: 0, sender: 'a', content: 'hi' },
      { createdAt: 0, sender: 'b', content: 'secret', deleted: true },
      { createdAt: 0, sender: 'a', content: 'x', fileUrl: 'u', fileName: 'cat.png' },
      { createdAt: 0, sender: 'b', content: 'p', poll: { question: 'Tea?', options: ['Yes'] }, votes: { a: [0] } },
    ], s => s.toUpperCase());
    const lines = out.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/A: hi$/);
    expect(out).not.toContain('secret');
    expect(lines[2]).toContain('(attachment: cat.png)');
    expect(lines[3]).toContain('Poll: Tea? [Yes: 1]');
  });
});

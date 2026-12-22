import { describe, it, expect } from 'vitest';
import { encodeText, encodeControl, encodePoll, applyPayload, applyControls } from '../payload';

const msg = (id, sender, content, at = 0) => applyPayload({ _id: id, sender: { _id: sender }, content, createdAt: at });

describe('message payloads', () => {
  it('leaves ordinary text alone', () => {
    expect(encodeText('hello')).toBe('hello');
    expect(msg('1', 'a', 'hello').content).toBe('hello');
  });

  it('carries a quoted reply', () => {
    const wire = encodeText('yes', { replyTo: { id: '1', from: 'a', text: 'coming?' } });
    const out = msg('2', 'b', wire);
    expect(out.content).toBe('yes');
    expect(out.replyTo).toEqual({ id: '1', from: 'a', text: 'coming?' });
  });

  it('does not treat typed JSON as a command', () => {
    const typed = encodeControl('edit', '1', { text: 'x' });
    const out = msg('2', 'b', encodeText(typed));
    expect(out.control).toBeUndefined();
    expect(out.content).toBe(typed);
  });

  it('applies reactions, replacing and removing them', () => {
    const base = msg('1', 'a', 'hi');
    const react = (id, who, emoji, at) => msg(id, who, encodeControl('react', '1', { emoji }), at);
    expect(applyControls([base, react('2', 'b', '👍', 1)])[0].reactions).toEqual({ b: '👍' });
    expect(applyControls([base, react('2', 'b', '👍', 1), react('3', 'b', '', 2)])[0].reactions).toEqual({});
    expect(applyControls([base, react('2', 'b', '👍', 1)])).toHaveLength(1);
  });

  it('counts one ballot per person and ignores options that do not exist', () => {
    const poll = msg('1', 'a', encodePoll('Tea?', ['Yes', 'No']));
    const vote = (id, who, choice, at) => msg(id, who, encodeControl('vote', '1', { choice }), at);
    const [out] = applyControls([poll, vote('2', 'b', [0], 1), vote('3', 'b', [1, 9], 2), vote('4', 'a', [0], 3)]);
    expect(out.votes).toEqual({ a: [0], b: [1] });
    expect(out.poll.options).toEqual(['Yes', 'No']);
  });

  it('lets only the author edit a message', () => {
    const base = msg('1', 'a', 'helo');
    const edit = (who) => msg('2', who, encodeControl('edit', '1', { text: 'hello' }), 1);
    expect(applyControls([base, edit('a')])[0]).toMatchObject({ content: 'hello', edited: true });
    expect(applyControls([base, edit('b')])[0]).toMatchObject({ content: 'helo' });
  });
});

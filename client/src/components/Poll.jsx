import React from 'react';
import { Icon } from './ui/Icon';

/** A poll and its running count. Votes are encrypted messages, tallied here. */
export const Poll = ({ message, userId, onVote }) => {
  const votes = message.votes || {};
  const mine = votes[userId] || [];
  const total = Object.keys(votes).length;

  return (
    <div className="w-64 max-w-full">
      <p className="text-title-sm break-words">{message.poll.question}</p>
      <div className="mt-1.5 space-y-1.5">
        {message.poll.options.map((option, i) => {
          const count = Object.values(votes).filter(choice => choice.includes(i)).length;
          const chosen = mine.includes(i);
          return (
            <button
              key={i}
              type="button"
              aria-pressed={chosen}
              onClick={() => onVote?.(message, chosen ? [] : [i])}
              className="w-full text-left rounded-lg px-2 py-1.5 bg-black/10 hover:bg-black/15"
            >
              <span className="flex items-center gap-1.5">
                <Icon name={chosen ? 'check_circle' : 'radio_button_unchecked'} filled={chosen} className="text-[18px]" />
                <span className="flex-1 min-w-0 text-body-sm break-words">{option}</span>
                <span className="text-caption tabular-nums">{count}</span>
              </span>
              <span className="block mt-1 h-1 rounded-full bg-black/10 overflow-hidden">
                <span className="block h-full bg-current opacity-60" style={{ width: total ? `${(count / total) * 100}%` : 0 }} />
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-[11px] opacity-70">{total} {total === 1 ? 'vote' : 'votes'}</p>
    </div>
  );
};

import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';

export const markdownPlugins = [rehypeRaw, [rehypeSanitize, {
  ...defaultSchema,
  tagNames: [...defaultSchema.tagNames, 'u'],
}]];

export function parseQuiz(text) {
  const match = text.match(/\[QUIZ:\s*(\[[\s\S]*?\])\s*\]/);
  if (!match) return null;
  try {
    const questions = JSON.parse(match[1]);
    if (Array.isArray(questions) && questions.length > 0 && questions.length <= 10 &&
      questions.every(q => typeof q?.question === 'string' && Array.isArray(q.options) &&
        q.options.length >= 2 && q.options.length <= 8 && q.options.every(o => typeof o === 'string') &&
        Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length &&
        typeof q.explanation === 'string')) {
      return { questions, remaining: text.replace(match[0], '') };
    }
  } catch {
    // Incomplete streamed quizzes remain plain text.
  }
  return null;
}

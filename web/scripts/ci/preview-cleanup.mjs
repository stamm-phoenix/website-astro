export async function closedPreviews(github, repo, candidates) {
  const closed = [];
  for (const number of candidates) {
    if (typeof number !== 'string' || !/^[1-9]\d{0,5}$/.test(number)) {
      throw new Error('Invalid preview number in inventory');
    }
    try {
      const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: Number(number) });
      if (pr.state === 'closed') closed.push(number);
    } catch (error) {
      // Old resources with no matching pull request cannot be removed automatically.
      if (error.status !== 404) throw error;
    }
    if (closed.length === 100) break; // Stay below the Actions matrix limit.
  }
  return closed;
}

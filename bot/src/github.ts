/**
 * The few GitHub REST calls the bot needs to open a pull request with new monsters: read a file, make a branch,
 * commit the file, open the PR. The token lives only in the server's env file (GITHUB_TOKEN), never in the repo.
 */

interface GitHubOptions {
  token: string;
  /** owner/name */
  repo: string;
  base: string;
  fetch?: typeof fetch;
}

/** GitHub says it isn't there (every other error means "don't know"). */
export const notThere = (e: unknown) => /: 404 /.test(String(e));

export class GitHub {
  private f: typeof fetch;
  constructor(private o: GitHubOptions) {
    this.f = o.fetch ?? fetch;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.f(`https://api.github.com/repos/${this.o.repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.o.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'og-sim-monster-bot',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return (await res.json()) as T;
  }

  async headSha(branch = this.o.base): Promise<string> {
    return (await this.call<{ object: { sha: string } }>('GET', `/git/ref/heads/${branch}`)).object.sha;
  }

  async createBranch(name: string, sha: string) {
    await this.call('POST', '/git/refs', { ref: `refs/heads/${name}`, sha });
  }

  async readFile(path: string, ref: string): Promise<{ text: string; sha: string } | null> {
    try {
      const r = await this.call<{ content: string; sha: string }>('GET', `/contents/${path}?ref=${encodeURIComponent(ref)}`);
      return { text: Buffer.from(r.content, 'base64').toString('utf8'), sha: r.sha };
    } catch (e) {
      if (notThere(e)) return null;
      throw e;
    }
  }

  async writeFile(path: string, branch: string, text: string, sha: string | null, message: string) {
    await this.call('PUT', `/contents/${path}`, { message, branch, content: Buffer.from(text, 'utf8').toString('base64'), ...(sha ? { sha } : {}) });
  }

  async openPull(head: string, title: string, body: string): Promise<{ number: number }> {
    return this.call('POST', '/pulls', { head, base: this.o.base, title, body });
  }

  async pull(n: number): Promise<{ state: string; merged: boolean; head: { ref: string }; body: string | null }> {
    return this.call('GET', `/pulls/${n}`);
  }

  /** A review that only says something. Claude hears about reviews on a pull request it watches, not about plain comments. */
  async reviewNote(n: number, body: string) {
    await this.call('POST', `/pulls/${n}/reviews`, { event: 'COMMENT', body });
  }

  async updatePullBody(n: number, body: string) {
    await this.call('PATCH', `/pulls/${n}`, { body });
  }

  async closePull(n: number) {
    await this.call('PATCH', `/pulls/${n}`, { state: 'closed' });
  }

  async assign(n: number, who: string) {
    await this.call('POST', `/issues/${n}/assignees`, { assignees: [who] });
  }

  /** Makes a branch hold just this one file, in a single commit without a history: for results that change all the time. */
  async publishFile(branch: string, path: string, text: string, message: string, who: { name: string; email: string }) {
    const tree = await this.call<{ sha: string }>('POST', '/git/trees', { tree: [{ path, mode: '100644', type: 'blob', content: text }] });
    const commit = await this.call<{ sha: string }>('POST', '/git/commits', { message, tree: tree.sha, parents: [], author: who, committer: who });
    try {
      await this.call('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
    } catch (e) {
      // 422: the branch isn't there yet.
      if (!/: (404|422) /.test(String(e))) throw e;
      await this.createBranch(branch, commit.sha);
    }
  }
}

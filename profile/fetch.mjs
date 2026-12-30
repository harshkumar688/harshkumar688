import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'data');
const outFile = path.join(outDir, 'github.json');

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set. Skipping fetch (render will use sample data).');
  process.exit(0);
}

const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
const username = config.username;

const query = `
query($login: String!) {
  user(login: $login) {
    login
    followers {
      totalCount
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

async function main() {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards-fetcher',
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL API error (${res.status}): ${text}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  if (!user) {
    throw new Error(`User "${username}" not found.`);
  }

  const repos = user.repositories.nodes || [];
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);

  const langTotals = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node.name;
      const prev = langTotals.get(name) || { name, size: 0, color: edge.node.color || '#E1141A' };
      prev.size += edge.size;
      langTotals.set(name, prev);
    }
  }

  const languages = [...langTotals.values()]
    .sort((a, b) => b.size - a.size)
    .slice(0, 8);

  const cc = user.contributionsCollection;
  const calendar = cc.contributionCalendar;
  const days = calendar.weeks.flatMap((w) => w.contributionDays);

  // Compute longest and current streak
  let longest = { count: 0, start: '', end: '' };
  let cur = { count: 0, start: '', end: '' };
  for (const d of days) {
    if (d.contributionCount > 0) {
      if (cur.count === 0) cur.start = d.date;
      cur.count += 1;
      cur.end = d.date;
      if (cur.count > longest.count) {
        longest = { ...cur };
      }
    } else {
      cur = { count: 0, start: '', end: '' };
    }
  }

  let currentStreak = { count: 0, start: '', end: '' };
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const d = days[i];
    if (d.contributionCount > 0) {
      if (currentStreak.count === 0) currentStreak.end = d.date;
      currentStreak.start = d.date;
      currentStreak.count += 1;
    } else if (i === days.length - 1) {
      // Allow today to be 0 if yesterday has contributions
      continue;
    } else {
      break;
    }
  }

  const payload = {
    fetchedAt: new Date().toISOString(),
    sample: false,
    username: user.login,
    stats: {
      commits: cc.totalCommitContributions + (cc.restrictedContributionsCount || 0),
      prs: cc.totalPullRequestContributions,
      issues: cc.totalIssueContributions,
      stars: totalStars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    languages,
    calendar: {
      totalContributions: calendar.totalContributions,
      weeks: calendar.weeks,
      longestStreak: longest,
      currentStreak,
    },
  };

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Saved GitHub data for ${user.login} to ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

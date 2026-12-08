import { describe, expect, it } from 'vitest';
import { robotsAllows } from '../src/robots.ts';

describe('robots.txt', () => {
  const url = (path: string) => `https://broker.example${path}`;

  it('follows the longest matching rule, with Allow winning a tie', () => {
    const robots = 'User-agent: *\nDisallow: /privacy\nAllow: /privacy/request\nDisallow: /*.pdf$\n';
    expect(robotsAllows(robots, url('/privacy/request'), 'TarnblauFormRobot')).toBe(true);
    expect(robotsAllows(robots, url('/privacy/other'), 'TarnblauFormRobot')).toBe(false);
    expect(robotsAllows(robots, url('/files/terms.pdf'), 'TarnblauFormRobot')).toBe(false);
    expect(robotsAllows(robots, url('/files/terms.pdf?x=1'), 'TarnblauFormRobot')).toBe(true);
    expect(robotsAllows(robots, url('/'), 'TarnblauFormRobot')).toBe(true);
  });

  it('prefers a group for our token over the group for everybody', () => {
    const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: TarnblauFormRobot\nAllow: /\n';
    expect(robotsAllows(robots, url('/form'), 'TarnblauFormRobot')).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow: /\n', url('/form'), 'TarnblauFormRobot')).toBe(false);
  });

  it('reads agents listed together as one group and ignores comments and other fields', () => {
    const robots = '# hi\nUser-agent: Googlebot\nUser-agent: *\nCrawl-delay: 5\nDisallow: /form # no robots\n';
    expect(robotsAllows(robots, url('/form'), 'TarnblauFormRobot')).toBe(false);
    expect(robotsAllows('', url('/form'), 'TarnblauFormRobot')).toBe(true);
  });
});

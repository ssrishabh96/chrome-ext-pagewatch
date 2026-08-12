/**
 * PageWatch — Engagement Tracker
 * Lightweight usage-analytics module (100% local, no external calls).
 * Tracks feature adoption, session patterns, and retention signals.
 */

const EngagementTracker = {
  STORAGE_KEY: 'pagewatch_engagement',

  async getData() {
    const result = await chrome.storage.local.get(this.STORAGE_KEY);
    return result[this.STORAGE_KEY] || {
      installDate: null,
      totalOpens: 0,
      pagesAdded: 0,
      changesDetected: 0,
      diffsViewed: 0,
      checksTriggered: 0,
      exportsCompleted: 0,
      importsCompleted: 0,
      sessionsPerDay: {},
      featureUsage: {
        add_watch: 0,
        remove_watch: 0,
        check_now: 0,
        diff_viewed: 0,
        export: 0,
        import: 0,
        pause: 0,
        resume: 0,
        pause_all: 0,
        resume_all: 0,
        edit_watch: 0,
        test_fetch: 0,
        settings: 0,
        context_menu: 0,
        keyboard_shortcut: 0,
        side_by_side: 0
      },
      streaks: {
        current: 0,
        longest: 0,
        lastActiveDate: null
      },
      milestones: {
        first_watch: false,
        fifth_watch: false,
        first_change: false,
        tenth_change: false,
        hundredth_change: false,
        first_diff: false,
        first_export: false,
        week_streak: false,
        power_user: false
      }
    };
  },

  async save(data) {
    await chrome.storage.local.set({ [this.STORAGE_KEY]: data });
  },

  async trackOpen() {
    const data = await this.getData();
    data.totalOpens++;

    const today = new Date().toISOString().split('T')[0];
    data.sessionsPerDay[today] = (data.sessionsPerDay[today] || 0) + 1;

    // Streak tracking
    if (data.streaks.lastActiveDate !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
      if (data.streaks.lastActiveDate === yesterday) {
        data.streaks.current++;
      } else if (data.streaks.lastActiveDate) {
        data.streaks.current = 1;
      } else {
        data.streaks.current = 1;
      }
      data.streaks.longest = Math.max(data.streaks.longest, data.streaks.current);
      data.streaks.lastActiveDate = today;
      if (data.streaks.current >= 7) data.milestones.week_streak = true;
    }

    await this.save(data);
    return data;
  },

  async trackFeature(feature) {
    const data = await this.getData();
    if (data.featureUsage[feature] !== undefined) {
      data.featureUsage[feature]++;
    }

    // Milestone checks
    switch (feature) {
      case 'add_watch':
        data.pagesAdded++;
        if (data.pagesAdded >= 1) data.milestones.first_watch = true;
        if (data.pagesAdded >= 5) data.milestones.fifth_watch = true;
        break;
      case 'diff_viewed':
        data.diffsViewed++;
        if (data.diffsViewed >= 1) data.milestones.first_diff = true;
        break;
      case 'export':
        data.exportsCompleted++;
        if (data.exportsCompleted >= 1) data.milestones.first_export = true;
        break;
      case 'change_detected':
        data.changesDetected++;
        if (data.changesDetected >= 1) data.milestones.first_change = true;
        if (data.changesDetected >= 10) data.milestones.tenth_change = true;
        if (data.changesDetected >= 100) data.milestones.hundredth_change = true;
        break;
    }

    // Power user: used 6+ distinct features
    const featuresUsed = Object.values(data.featureUsage).filter(v => v > 0).length;
    if (featuresUsed >= 6) data.milestones.power_user = true;

    await this.save(data);
  },

  async setInstallDate() {
    const data = await this.getData();
    if (!data.installDate) {
      data.installDate = new Date().toISOString();
      await this.save(data);
    }
  },

  async getRetentionSummary() {
    const data = await this.getData();
    const installDate = data.installDate ? new Date(data.installDate) : new Date();
    const daysSinceInstall = Math.floor((Date.now() - installDate.getTime()) / 86400000);
    const activeDays = Object.keys(data.sessionsPerDay).length;

    return {
      daysSinceInstall,
      activeDays,
      retentionRate: daysSinceInstall > 0 ? Math.round((activeDays / daysSinceInstall) * 100) : 100,
      currentStreak: data.streaks.current,
      longestStreak: data.streaks.longest,
      avgSessionsPerDay: activeDays > 0 ? Math.round(data.totalOpens / activeDays * 10) / 10 : 0,
      milestones: data.milestones
    };
  }
};

if (typeof window !== 'undefined') {
  window.EngagementTracker = EngagementTracker;
}

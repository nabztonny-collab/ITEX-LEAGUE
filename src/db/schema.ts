import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const userRoles = pgTable('user_roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // SUPER_ADMIN | LEAGUE_ADMIN | EDITOR | TEAM_MANAGER | VIEWER
  description: text('description').notNull().default(''),
  permissionsJson: text('permissions_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const venues = pgTable('venues', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  location: text('location').notNull().default(''),
  capacity: integer('capacity').default(5000),
  surfaceType: text('surface_type').notNull().default('Natural Grass'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const teams = pgTable(
  'teams',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    slug: text('slug').notNull().unique(),
    motto: text('motto').notNull().default(''),
    description: text('description').notNull().default(''),
    badgeUrl: text('badge_url').notNull().default(''),
    teamPhotoUrl: text('team_photo_url').notNull().default(''),
    primaryColor: text('primary_color').notNull().default('#1D6FF2'),
    secondaryColor: text('secondary_color').notNull().default('#F5C518'),
    managerName: text('manager_name').notNull().default(''),
    managerEmail: text('manager_email').notNull().default(''),
    managerPhotoUrl: text('manager_photo_url').notNull().default(''),
    assistantManagers: text('assistant_managers').notNull().default('[]'),
    assistantManagerProfiles: text('assistant_manager_profiles').notNull().default('[]'),
    homeVenueId: integer('home_venue_id').references(() => venues.id, { onDelete: 'set null' }),
    isActive: boolean('is_active').notNull().default(true),
    isArchived: boolean('is_archived').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('teams_active_idx').on(table.isActive)]
);

export const seasons = pgTable(
  'seasons',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('upcoming'), // upcoming | active | closed | archived
    competitionFormat: text('competition_format').notNull().default('round_robin_double'), // round_robin_single | round_robin_double | group_knockout | knockout_bracket | friendly_series
    competitionType: text('competition_type').notNull().default('league'), // league | cup_groups_knockout | knockout | friendly
    defaultHalfMinutes: integer('default_half_minutes').notNull().default(45),
    qualifiersPerGroup: integer('qualifiers_per_group').notNull().default(2),
    knockoutRounds: text('knockout_rounds').notNull().default(''),
    knockoutRulesJson: text('knockout_rules_json').notNull().default('[]'),
    pointsWin: integer('points_win').notNull().default(3),
    pointsDraw: integer('points_draw').notNull().default(1),
    pointsLoss: integer('points_loss').notNull().default(0),
    tieBreakerOrder: text('tie_breaker_order').notNull().default('goal_diff,goals_for,head_to_head,wins'),
    championTeamId: integer('champion_team_id').references(() => teams.id, { onDelete: 'set null' }),
    description: text('description').notNull().default(''),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('seasons_status_idx').on(table.status)]
);

export const competitionGroups = pgTable(
  'competition_groups',
  {
    id: serial('id').primaryKey(),
    seasonId: integer('season_id')
      .references(() => seasons.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    qualifiersCount: integer('qualifiers_count').notNull().default(2),
    sortOrder: integer('sort_order').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('comp_groups_season_name_uidx').on(table.seasonId, table.name),
    index('comp_groups_season_idx').on(table.seasonId),
  ]
);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    roleId: integer('role_id')
      .references(() => userRoles.id)
      .notNull(),
    managedTeamId: integer('managed_team_id').references(() => teams.id, { onDelete: 'set null' }),
    passwordHash: text('password_hash').notNull().default(''),
    passwordSalt: text('password_salt').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const teamRegistrations = pgTable(
  'team_registrations',
  {
    id: serial('id').primaryKey(),
    seasonId: integer('season_id')
      .references(() => seasons.id, { onDelete: 'cascade' })
      .notNull(),
    teamId: integer('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('approved'), // registered | approved | withdrawn
    groupName: text('group_name').notNull().default(''),
    registeredAt: timestamp('registered_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('team_reg_season_team_uidx').on(table.seasonId, table.teamId),
    index('team_reg_season_idx').on(table.seasonId),
  ]
);

export const players = pgTable(
  'players',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    fullName: text('full_name').notNull(),
    jerseyName: text('jersey_name').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    shirtNumber: integer('shirt_number'),
    position: text('position').notNull().default('Central Midfielder'), // Goalkeeper | Left Back | Right Back | Centre Back | Defensive Midfielder | Central Midfielder | Attacking Midfielder | Centre Forward | Left Winger | Right Winger (plus legacy GK/DEF/MID/FWD)
    nationality: text('nationality').notNull().default('Uganda'),
    biography: text('biography').notNull().default(''),
    awardsSummary: text('awards_summary').notNull().default(''),
    appearances: integer('appearances').notNull().default(0),
    goals: integer('goals').notNull().default(0),
    assists: integer('assists').notNull().default(0),
    yellowCards: integer('yellow_cards').notNull().default(0),
    redCards: integer('red_cards').notNull().default(0),
    motmAwards: integer('motm_awards').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('players_team_idx').on(table.teamId)]
);

export const fixtures = pgTable(
  'fixtures',
  {
    id: serial('id').primaryKey(),
    seasonId: integer('season_id')
      .references(() => seasons.id, { onDelete: 'cascade' })
      .notNull(),
    matchweek: integer('matchweek').notNull().default(1),
    stage: text('stage').notNull().default('matchday'),
    groupName: text('group_name').notNull().default(''),
    halfDurationMinutes: integer('half_duration_minutes').notNull().default(45),
    homeTeamId: integer('home_team_id').references(() => teams.id, { onDelete: 'restrict' }),
    awayTeamId: integer('away_team_id').references(() => teams.id, { onDelete: 'restrict' }),
    homePlaceholder: text('home_placeholder').notNull().default(''),
    awayPlaceholder: text('away_placeholder').notNull().default(''),
    bracketKey: text('bracket_key').notNull().default(''),
    homeSourceRule: text('home_source_rule').notNull().default(''),
    awaySourceRule: text('away_source_rule').notNull().default(''),
    venueId: integer('venue_id').references(() => venues.id, { onDelete: 'set null' }),
    matchDate: text('match_date').notNull(), // YYYY-MM-DD
    kickoffTime: text('kickoff_time').notNull(), // HH:mm
    timezone: text('timezone').notNull().default('EAT'),
    status: text('status').notNull().default('scheduled'), // scheduled | live | full_time | postponed | cancelled
    liveMinute: integer('live_minute'),
    liveBaseMinute: integer('live_base_minute'),
    liveClockStartedAt: timestamp('live_clock_started_at'),
    livePeriod: text('live_period').notNull().default(''),
    addedTimeFirstHalf: integer('added_time_first_half').notNull().default(0),
    addedTimeSecondHalf: integer('added_time_second_half').notNull().default(0),
    extraTimeEnabled: boolean('extra_time_enabled').notNull().default(false),
    addedTimeEtFirstHalf: integer('added_time_et_first_half').notNull().default(0),
    addedTimeEtSecondHalf: integer('added_time_et_second_half').notNull().default(0),
    penaltiesHomeScore: integer('penalties_home_score'),
    penaltiesAwayScore: integer('penalties_away_score'),
    homeScore: integer('home_score'),
    awayScore: integer('away_score'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('fixtures_season_idx').on(table.seasonId),
    index('fixtures_date_idx').on(table.matchDate),
    index('fixtures_status_idx').on(table.status),
  ]
);

export const matchResults = pgTable('match_results', {
  id: serial('id').primaryKey(),
  fixtureId: integer('fixture_id')
    .references(() => fixtures.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  homeGoals: integer('home_goals').notNull().default(0),
  awayGoals: integer('away_goals').notNull().default(0),
  halfTimeHome: integer('half_time_home'),
  halfTimeAway: integer('half_time_away'),
  attendance: integer('attendance'),
  referee: text('referee').notNull().default(''),
  matchReport: text('match_report').notNull().default(''),
  statsJson: text('stats_json').notNull().default('{}'),
  lineupsJson: text('lineups_json').notNull().default('{}'),
  commentaryJson: text('commentary_json').notNull().default('[]'),
  motmPlayerId: integer('motm_player_id').references(() => players.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('draft'), // draft | confirmed
  confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  confirmedAt: timestamp('confirmed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const matchEvents = pgTable(
  'match_events',
  {
    id: serial('id').primaryKey(),
    fixtureId: integer('fixture_id')
      .references(() => fixtures.id, { onDelete: 'cascade' })
      .notNull(),
    teamId: integer('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    playerId: integer('player_id').references(() => players.id, { onDelete: 'set null' }),
    playerName: text('player_name').notNull().default(''),
    assistPlayerId: integer('assist_player_id').references(() => players.id, { onDelete: 'set null' }),
    assistPlayerName: text('assist_player_name').notNull().default(''),
    eventType: text('event_type').notNull(), // goal | own_goal | penalty_goal | penalty_missed | yellow_card | second_yellow | red_card | substitution | shot_on_target | shot_off_target | foul | offside | save | corner | throw_in | free_kick | goal_kick
    minute: integer('minute').notNull().default(1),
    displayMinute: text('display_minute').notNull().default(''),
    dismissalReason: text('dismissal_reason').notNull().default(''),
    subReason: text('sub_reason').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    recordedByEmail: text('recorded_by_email').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('match_events_fixture_idx').on(table.fixtureId)]
);

export const seasonStandings = pgTable(
  'season_standings',
  {
    id: serial('id').primaryKey(),
    seasonId: integer('season_id')
      .references(() => seasons.id, { onDelete: 'cascade' })
      .notNull(),
    teamId: integer('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    position: integer('position').notNull().default(1),
    played: integer('played').notNull().default(0),
    won: integer('won').notNull().default(0),
    drawn: integer('drawn').notNull().default(0),
    lost: integer('lost').notNull().default(0),
    goalsFor: integer('goals_for').notNull().default(0),
    goalsAgainst: integer('goals_against').notNull().default(0),
    goalDifference: integer('goal_difference').notNull().default(0),
    points: integer('points').notNull().default(0),
    cleanSheets: integer('clean_sheets').notNull().default(0),
    winStreak: integer('win_streak').notNull().default(0),
    bestWinStreak: integer('best_win_streak').notNull().default(0),
    form: text('form').notNull().default(''), // e.g., W,W,D,L,W
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('standings_season_team_uidx').on(table.seasonId, table.teamId),
    index('standings_season_pos_idx').on(table.seasonId, table.position),
  ]
);

export const newsAnnouncements = pgTable(
  'news_announcements',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    category: text('category').notNull().default('tournament_news'),
    summary: text('summary').notNull().default(''),
    content: text('content').notNull(),
    imageUrl: text('image_url').notNull().default(''),
    seasonId: integer('season_id').references(() => seasons.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('published'), // draft | scheduled | published | archived
    isImportant: boolean('is_important').notNull().default(false),
    publishedAt: timestamp('published_at'),
    scheduledFor: timestamp('scheduled_for'),
    authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('news_status_idx').on(table.status)]
);

export const awards = pgTable(
  'awards',
  {
    id: serial('id').primaryKey(),
    seasonId: integer('season_id')
      .references(() => seasons.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('champion'), // champion | golden_boot | golden_glove | mvp | fair_play | coach_of_season
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'set null' }),
    playerId: integer('player_id').references(() => players.id, { onDelete: 'set null' }),
    recipientName: text('recipient_name').notNull(),
    metricValue: text('metric_value').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('awards_season_idx').on(table.seasonId)]
);

export const adminActivityLogs = pgTable(
  'admin_activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system'),
    actorRole: text('actor_role').notNull().default('SYSTEM'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    summary: text('summary').notNull(),
    detailsJson: text('details_json').notNull().default('{}'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('logs_created_idx').on(table.createdAt)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    type: text('type').notNull(), // new_fixture | fixture_change | published_result | announcement | new_season
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkUrl: text('link_url').notNull().default('/'),
    seasonId: integer('season_id').references(() => seasons.id, { onDelete: 'set null' }),
    isImportant: boolean('is_important').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_created_idx').on(table.createdAt)]
);

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: serial('id').primaryKey(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent').notNull().default(''),
  topics: text('topics').notNull().default('all'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const playerTransfers = pgTable(
  'player_transfers',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .references(() => players.id, { onDelete: 'cascade' })
      .notNull(),
    fromTeamId: integer('from_team_id').references(() => teams.id, { onDelete: 'set null' }),
    toTeamId: integer('to_team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    seasonId: integer('season_id').references(() => seasons.id, { onDelete: 'set null' }),
    transferDate: text('transfer_date').notNull(), // YYYY-MM-DD
    transferType: text('transfer_type').notNull().default('Permanent'), // Permanent | Free | Loan | Loan Return
    loanEndDate: text('loan_end_date'), // YYYY-MM-DD for Loan spell end
    loanEndSeasonId: integer('loan_end_season_id').references(() => seasons.id, { onDelete: 'set null' }),
    loanReturnStatus: text('loan_return_status').notNull().default('none'), // none | active | returned
    loanReturnedAt: timestamp('loan_returned_at'),
    originalShirtNumber: integer('original_shirt_number'),
    notes: text('notes').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('player_transfers_player_idx').on(table.playerId),
    index('player_transfers_loan_status_idx').on(table.loanReturnStatus),
  ]
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    category: text('category').notNull().default('general'),
    mediaType: text('media_type').notNull().default('image'), // image | video | icon
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull().default(0),
    dataBase64: text('data_base64').notNull(),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    uploadedByEmail: text('uploaded_by_email').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('media_assets_category_idx').on(table.category)]
);

export const siteConfigs = pgTable('site_configs', {
  key: text('key').primaryKey(), // branding | hero | content
  draftJson: text('draft_json').notNull(),
  publishedJson: text('published_json').notNull(),
  previousPublishedJson: text('previous_published_json').notNull().default(''),
  updatedByEmail: text('updated_by_email').notNull().default('system'),
  draftUpdatedAt: timestamp('draft_updated_at').defaultNow().notNull(),
  publishedAt: timestamp('published_at').defaultNow().notNull(),
});

export const adminInvitations = pgTable(
  'admin_invitations',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull().default(''),
    roleName: text('role_name').notNull().default('LEAGUE_ADMIN'),
    managedTeamId: integer('managed_team_id').references(() => teams.id, { onDelete: 'set null' }),
    codeHash: text('code_hash').notNull(),
    codeSalt: text('code_salt').notNull(),
    attempts: integer('attempts').notNull().default(0),
    status: text('status').notNull().default('pending'), // pending | verified | accepted | revoked
    invitedByUserId: integer('invited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    invitedByEmail: text('invited_by_email').notNull().default(''),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('admin_invitations_email_idx').on(table.email)]
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('admin_sessions_user_idx').on(table.userId)]
);

export const chatParticipants = pgTable(
  'chat_participants',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull().default(''),
    passwordHash: text('password_hash').notNull(),
    passwordSalt: text('password_salt').notNull(),
    avatarColor: text('avatar_color').notNull().default('#1D6FF2'),
    avatarData: text('avatar_data').notNull().default(''),
    avatarMime: text('avatar_mime').notNull().default(''),
    avatarUpdatedAt: timestamp('avatar_updated_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('chat_participants_email_uidx').on(table.email)]
);

export const chatSessions = pgTable(
  'chat_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    deviceIdHash: text('device_id_hash').notNull().default(''),
    participantId: integer('participant_id')
      .references(() => chatParticipants.id, { onDelete: 'cascade' })
      .notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('chat_sessions_participant_idx').on(table.participantId),
    index('chat_sessions_device_idx').on(table.deviceIdHash),
  ]
);

export const chatPasswordResets = pgTable(
  'chat_password_resets',
  {
    id: serial('id').primaryKey(),
    participantId: integer('participant_id')
      .references(() => chatParticipants.id, { onDelete: 'cascade' })
      .notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('chat_password_resets_participant_idx').on(table.participantId),
    index('chat_password_resets_created_idx').on(table.createdAt),
  ]
);

export const matchChatMessages = pgTable(
  'match_chat_messages',
  {
    id: serial('id').primaryKey(),
    fixtureId: integer('fixture_id')
      .references(() => fixtures.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => chatParticipants.id, { onDelete: 'cascade' })
      .notNull(),
    displayName: text('display_name').notNull(),
    avatarColor: text('avatar_color').notNull().default('#1D6FF2'),
    replyToMessageId: integer('reply_to_message_id'),
    message: text('message').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('match_chat_messages_fixture_idx').on(table.fixtureId, table.id)]
);

export const appReviews = pgTable(
  'app_reviews',
  {
    id: serial('id').primaryKey(),
    deviceIdHash: text('device_id_hash').notNull().default(''),
    rating: integer('rating').notNull(),
    performanceAreas: text('performance_areas').notNull().default('[]'),
    feedback: text('feedback').notNull().default(''),
    reviewerName: text('reviewer_name').notNull().default(''),
    activeUsageHours: integer('active_usage_hours').notNull().default(0),
    appPlatform: text('app_platform').notNull().default('web'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('app_reviews_created_idx').on(table.createdAt),
    index('app_reviews_device_idx').on(table.deviceIdHash),
  ]
);

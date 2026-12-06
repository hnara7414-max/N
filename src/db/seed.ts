import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  posts,
  stories,
  conversations,
  conversationMembers,
  messages,
} from './schema.ts';

let seeded = false;

export async function ensureInitialCommunitiesAndShowcase() {
  if (seeded) return;
  try {
    const countRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(posts);
    if ((countRes[0]?.count ?? 0) > 0) {
      seeded = true;
      return;
    }

    const showcaseUsers = [
      {
        uid: 'n_official_curator',
        username: 'n_studio',
        displayName: 'N Editorial',
        email: 'editorial@n-platform.app',
        avatarUrl: '/src/assets/images/n_avatar_creator_1796539110551.jpg',
        bio: 'Official N design journal, visual stories, and architectural photography.',
        role: 'user',
        referralCode: 'NSTUDIO1',
      },
      {
        uid: 'n_creator_kenji',
        username: 'kenji.frames',
        displayName: 'Kenji Takahashi',
        email: 'kenji@n-platform.app',
        avatarUrl: '/src/assets/images/n_feed_tokyo_1796539109767.jpg',
        bio: 'Tokyo street architecture, nocturnal reflections, and soundscapes.',
        role: 'user',
        referralCode: 'KENJI26',
      },
      {
        uid: 'n_creator_astrid',
        username: 'astrid.nord',
        displayName: 'Astrid Solberg',
        email: 'astrid@n-platform.app',
        avatarUrl: '/src/assets/images/n_feed_coast_1796539110042.jpg',
        bio: 'Nordic light, spatial acoustics, and minimalist industrial studios.',
        role: 'user',
        referralCode: 'ASTRID88',
      },
    ];

    for (const u of showcaseUsers) {
      await db.insert(users).values(u).onConflictDoNothing();
    }

    const showcasePosts = [
      {
        authorUid: 'n_creator_kenji',
        postType: 'post',
        caption:
          'Rain clears the noise out of Yanaka alleys right after dusk. Shot handheld on 35mm with zero flash. #tokyo #architecture #nightframes',
        mediaUrls: JSON.stringify(['/src/assets/images/n_feed_tokyo_1796539109767.jpg']),
        mediaTypes: JSON.stringify(['image']),
        hashtags: JSON.stringify(['tokyo', 'architecture', 'nightframes']),
        locationName: 'Yanaka, Tokyo',
        likesCount: 42,
        commentsCount: 0,
        sharesCount: 7,
      },
      {
        authorUid: 'n_creator_astrid',
        postType: 'post',
        caption:
          'Morning geometry in the concrete listening room. Acoustic balance meets quiet sunlight. #designstudio #minimalism #acoustics',
        mediaUrls: JSON.stringify(['/src/assets/images/n_feed_studio_1796539109936.jpg']),
        mediaTypes: JSON.stringify(['image']),
        hashtags: JSON.stringify(['designstudio', 'minimalism', 'acoustics']),
        locationName: 'Oslo, Norway',
        likesCount: 68,
        commentsCount: 0,
        sharesCount: 12,
      },
      {
        authorUid: 'n_official_curator',
        postType: 'reel',
        caption:
          'Zero-emission torque inside the concrete wind tunnel. Vertical motion reel from the N Design Lab. #mobility #reels #industrialdesign',
        mediaUrls: JSON.stringify(['/src/assets/images/n_reel_motion_1796539110202.jpg']),
        mediaTypes: JSON.stringify(['image']),
        hashtags: JSON.stringify(['mobility', 'reels', 'industrialdesign']),
        locationName: 'N Design Lab',
        likesCount: 95,
        commentsCount: 0,
        sharesCount: 19,
      },
      {
        authorUid: 'n_creator_astrid',
        postType: 'post',
        caption:
          'First mist over the basalt ridge before sunrise. Quiet water, sharp air. #nordic #landscape #photography',
        mediaUrls: JSON.stringify(['/src/assets/images/n_feed_coast_1796539110042.jpg']),
        mediaTypes: JSON.stringify(['image']),
        hashtags: JSON.stringify(['nordic', 'landscape', 'photography']),
        locationName: 'Faroe Coast',
        likesCount: 54,
        commentsCount: 0,
        sharesCount: 9,
      },
    ];

    await db.insert(posts).values(showcasePosts);

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.insert(stories).values([
      {
        authorUid: 'n_official_curator',
        mediaUrl: '/src/assets/images/n_onboarding_hero_1796539105978.jpg',
        mediaType: 'image',
        caption: 'Welcome to N — Connect. Create. Share.',
        expiresAt,
      },
      {
        authorUid: 'n_creator_kenji',
        mediaUrl: '/src/assets/images/n_feed_tokyo_1796539109767.jpg',
        mediaType: 'image',
        caption: 'Blue hour walk through Tokyo',
        expiresAt,
      },
      {
        authorUid: 'n_creator_astrid',
        mediaUrl: '/src/assets/images/n_feed_studio_1796539109936.jpg',
        mediaType: 'image',
        caption: 'Studio morning light check',
        expiresAt,
      },
    ]);

    const existingPublic = await db
      .select()
      .from(conversations)
      .where(eq(conversations.isPublic, true))
      .limit(1);

    if (existingPublic.length === 0) {
      const [comm1] = await db
        .insert(conversations)
        .values({
          isGroup: true,
          isPublic: true,
          title: 'N Global Creators',
          description: 'Public community for photographers, builders, and storytellers on N.',
          avatarUrl: '/src/assets/images/n_onboarding_hero_1796539105978.jpg',
          theme: 'cobalt',
          createdByUid: 'n_official_curator',
        })
        .returning();

      const [comm2] = await db
        .insert(conversations)
        .values({
          isGroup: true,
          isPublic: true,
          title: 'Design & Architecture',
          description: 'Share spatial photography, studio setups, and visual craft.',
          avatarUrl: '/src/assets/images/n_feed_studio_1796539109936.jpg',
          theme: 'obsidian',
          createdByUid: 'n_creator_astrid',
        })
        .returning();

      if (comm1) {
        await db.insert(conversationMembers).values([
          { conversationId: comm1.id, userUid: 'n_official_curator', role: 'admin' },
          { conversationId: comm1.id, userUid: 'n_creator_kenji', role: 'member' },
          { conversationId: comm1.id, userUid: 'n_creator_astrid', role: 'member' },
        ]);
        await db.insert(messages).values({
          conversationId: comm1.id,
          senderUid: 'n_official_curator',
          content:
            'Welcome to N Global Creators. Share your latest frames, ask for feedback, or start a live studio call.',
          messageType: 'text',
          isPinned: true,
        });
      }

      if (comm2) {
        await db.insert(conversationMembers).values([
          { conversationId: comm2.id, userUid: 'n_creator_astrid', role: 'admin' },
          { conversationId: comm2.id, userUid: 'n_creator_kenji', role: 'member' },
        ]);
        await db.insert(messages).values({
          conversationId: comm2.id,
          senderUid: 'n_creator_astrid',
          content: 'Drop your favorite natural light shots from this week.',
          messageType: 'text',
        });
      }
    }

    seeded = true;
  } catch (err) {
    console.error('Seed showcase skipped/error:', err);
  }
}

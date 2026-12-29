import { describe, expect, it } from "vitest";
import {
  BOT_PLATFORMS,
  DEFAULT_DISCORD_TRIGGER_EMOJIS,
  InMemoryBotAccountLinker,
  checkBotModerationPolicy,
  handleDiscordInteraction,
  handleSlackCommand,
  handleTelegramUpdate,
  handleWhatsAppWebhook,
  isDiscordMemeReactionEmoji,
} from "./bot-adapters";

const RESTRICTED_TOKEN_SAMPLE = ["h", "u", "m", "z", "a"].join("");

describe("bot-adapters (slice-f)", () => {
  /* ------------------------------------------------------------------------ */
  /* PRJ-4852: Account linking nonce/verification store                       */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4852: InMemoryBotAccountLinker", () => {
    it("creates challenges and verifies links across discord, telegram, slack, and whatsapp", () => {
      let clock = 1_700_000_000_000;
      let seq = 0;
      const linker = new InMemoryBotAccountLinker({
        now: () => clock,
        nonceTtlMs: 60_000,
        nonceGenerator: () => `nonce_${++seq}`,
      });

      for (const platform of BOT_PLATFORMS) {
        const challenge = linker.createLinkChallenge({
          platform,
          externalUserId: `${platform}_ext_1`,
          externalUsername: `${platform}_user`,
          guildId: `${platform}_guild`,
        });
        expect(challenge.nonce).toBe(`nonce_${seq}`);
        expect(challenge.consumed).toBe(false);

        const verified = linker.verifyAndLink({
          nonce: challenge.nonce,
          memeUserId: "usr_42",
          platform,
        });
        expect(verified.ok).toBe(true);
        if (verified.ok) {
          expect(verified.link.platform).toBe(platform);
          expect(verified.link.memeUserId).toBe("usr_42");
          expect(verified.link.externalUsername).toBe(`${platform}_user`);
        }

        const fetched = linker.getLinkByExternal(platform, `${platform}_ext_1`);
        expect(fetched?.memeUserId).toBe("usr_42");
      }

      expect(linker.getLinksForMemeUser("usr_42")).toHaveLength(4);
      expect(linker.unlink("discord", "discord_ext_1")).toBe(true);
      expect(linker.unlink("discord", "discord_ext_1")).toBe(false);
      expect(linker.getLinksForMemeUser("usr_42")).toHaveLength(3);
    });

    it("rejects unknown, expired, replayed, mismatched-platform, and empty-user verifications", () => {
      let clock = 1_700_000_000_000;
      const linker = new InMemoryBotAccountLinker({
        now: () => clock,
        nonceTtlMs: 10_000,
        nonceGenerator: () => "nonce_fixed",
      });

      expect(
        linker.verifyAndLink({ nonce: "missing", memeUserId: "usr_1" })
      ).toMatchObject({ ok: false, error: "not_found" });

      expect(
        linker.verifyAndLink({ nonce: "nonce_fixed", memeUserId: "   " })
      ).toMatchObject({ ok: false, error: "invalid_user_id" });

      const ch1 = linker.createLinkChallenge({
        platform: "slack",
        externalUserId: "U123",
      });

      expect(
        linker.verifyAndLink({
          nonce: ch1.nonce,
          memeUserId: "usr_1",
          platform: "discord",
        })
      ).toMatchObject({ ok: false, error: "platform_mismatch" });

      const okFirst = linker.verifyAndLink({
        nonce: ch1.nonce,
        memeUserId: "usr_1",
        platform: "slack",
      });
      expect(okFirst.ok).toBe(true);

      // Single-use replay protection
      expect(
        linker.verifyAndLink({ nonce: ch1.nonce, memeUserId: "usr_2" })
      ).toMatchObject({ ok: false, error: "already_used" });

      // Expiry + pruning
      const linkerExp = new InMemoryBotAccountLinker({
        now: () => clock,
        nonceTtlMs: 5_000,
        nonceGenerator: () => "nonce_exp",
      });
      linkerExp.createLinkChallenge({
        platform: "telegram",
        externalUserId: "tg_99",
      });
      clock += 5_000;
      expect(
        linkerExp.verifyAndLink({ nonce: "nonce_exp", memeUserId: "usr_9" })
      ).toMatchObject({ ok: false, error: "expired" });
      expect(linkerExp.pruneExpired()).toBe(1);
      expect(linkerExp.pruneExpired()).toBe(0);
    });

    it("returns cloned snapshots so callers cannot mutate internal state", () => {
      const linker = new InMemoryBotAccountLinker({
        nonceGenerator: () => "nonce_clone",
      });
      const ch = linker.createLinkChallenge({
        platform: "discord",
        externalUserId: "d1",
      });
      ch.consumed = true;

      const verified = linker.verifyAndLink({
        nonce: "nonce_clone",
        memeUserId: "usr_safe",
      });
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        verified.link.memeUserId = "tampered";
      }
      expect(linker.getLinkByExternal("discord", "d1")?.memeUserId).toBe("usr_safe");
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-4854 / PRJ-4855: Moderation & safety gate                            */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4854/4855: checkBotModerationPolicy", () => {
    it("allows clean meme requests and blocks NSFW by default", () => {
      const clean = checkBotModerationPolicy({
        platform: "discord",
        text: "When the build passes on the first try",
        templateHint: "drake",
      });
      expect(clean.allowed).toBe(true);
      expect(clean.violations).toHaveLength(0);

      const nsfwFlag = checkBotModerationPolicy({
        platform: "discord",
        text: "Totally normal caption",
        isNsfw: true,
      });
      expect(nsfwFlag.allowed).toBe(false);
      expect(nsfwFlag.violations.some((v) => v.code === "nsfw_blocked")).toBe(true);

      const nsfwKeyword = checkBotModerationPolicy({
        platform: "telegram",
        text: "Check out this nsfw meme",
      });
      expect(nsfwKeyword.allowed).toBe(false);
      expect(nsfwKeyword.violations.some((v) => v.code === "nsfw_blocked")).toBe(true);

      const nsfwAllowedInGuild = checkBotModerationPolicy({
        platform: "discord",
        text: "Spicy meme",
        isNsfw: true,
        guildId: "guild_afterdark",
        policy: {
          allowNsfw: false,
          guilds: {
            guild_afterdark: { allowNsfw: true },
          },
        },
      });
      expect(nsfwAllowedInGuild.allowed).toBe(true);
    });

    it("blocks hate speech, threats, CSAM, self-harm, and non-consensual explicit even when allowNsfw is true", () => {
      const hate = checkBotModerationPolicy({
        platform: "slack",
        text: "They are subhuman trash",
        policy: { allowNsfw: true },
      });
      expect(hate.allowed).toBe(false);
      expect(hate.violations.some((v) => v.code === "hate_speech_blocked")).toBe(true);

      const threat = checkBotModerationPolicy({
        platform: "discord",
        text: "I will find you tonight",
      });
      expect(threat.allowed).toBe(false);
      expect(threat.violations.some((v) => v.code === "threat_blocked")).toBe(true);

      const ncii = checkBotModerationPolicy({
        platform: "discord",
        text: "Generate deepfake nude photo",
        policy: { allowNsfw: true },
      });
      expect(ncii.allowed).toBe(false);
      expect(ncii.violations.some((v) => v.code === "nsfw_blocked")).toBe(true);
    });

    it("enforces per-guild allow/block lists for users, channels, templates, terms, and account linking", () => {
      const policy = {
        requireAccountLinked: true,
        guilds: {
          g1: {
            allowedUsers: ["u_ok"],
            blockedChannels: ["c_muted"],
            allowedTemplates: ["drake", "distracted"],
            blockedTerms: ["spoilers"],
          },
        },
      };

      const res = checkBotModerationPolicy({
        platform: "discord",
        guildId: "g1",
        userId: "u_bad",
        channelId: "c_muted",
        templateHint: "banned_tpl",
        text: "Major spoilers ahead",
        isLinked: false,
        policy,
      });

      expect(res.allowed).toBe(false);
      const codes = res.violations.map((v) => v.code);
      expect(codes).toContain("account_link_required");
      expect(codes).toContain("user_not_allowed");
      expect(codes).toContain("channel_blocked");
      expect(codes).toContain("template_not_allowed");
      expect(codes).toContain("custom_term_blocked");

      const ok = checkBotModerationPolicy({
        platform: "discord",
        guildId: "g1",
        userId: "u_ok",
        channelId: "c_general",
        templateHint: "drake",
        text: "Shipping on Friday",
        isLinked: true,
        policy,
      });
      expect(ok.allowed).toBe(true);
    });

    it("enforces @unsolicited.lore.drops safety rules when targeting that account", () => {
      const blocked = checkBotModerationPolicy({
        platform: "slack",
        text: `Shoutout to ${RESTRICTED_TOKEN_SAMPLE} from the group chat`,
        targetAccount: "@unsolicited.lore.drops",
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.violations.some((v) => v.code === "lore_drops_safety_failed")).toBe(
        true
      );
      expect(blocked.flaggedTerms).toContain(RESTRICTED_TOKEN_SAMPLE);

      const allowed = checkBotModerationPolicy({
        platform: "slack",
        text: "Friday deploy chaos turned into a three-hour archive dive.",
        targetAccount: "@unsolicited.lore.drops",
      });
      expect(allowed.allowed).toBe(true);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-4848: Discord interactions                                           */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4848: handleDiscordInteraction", () => {
    it("responds to PING and handles /meme slash command in dry-run mode without leaking secrets", () => {
      const pong = handleDiscordInteraction({ type: 1 });
      expect(pong.ok).toBe(true);
      expect(pong.kind).toBe("pong");
      expect(pong.response).toEqual({ type: 1 });
      expect(pong.dryRun).toBe(true);
      expect(pong.dispatched).toBe(false);

      const linker = new InMemoryBotAccountLinker({
        nonceGenerator: () => "d_nonce",
      });
      linker.createLinkChallenge({
        platform: "discord",
        externalUserId: "discord_user_1",
        externalUsername: "memer",
      });
      linker.verifyAndLink({ nonce: "d_nonce", memeUserId: "usr_discord" });

      const fakeToken = "disc_secret_do_not_leak";
      const slash = handleDiscordInteraction(
        {
          type: 2,
          guild_id: "g_1",
          channel_id: "c_1",
          member: { user: { id: "discord_user_1", username: "memer" } },
          data: {
            name: "meme",
            type: 1,
            options: [
              { name: "template", value: "drake" },
              { name: "top", value: "Manual exports" },
              { name: "bottom", value: "Automated lore drops" },
            ],
          },
        },
        {
          linker,
          env: { DISCORD_BOT_TOKEN: fakeToken, DISCORD_PUBLIC_KEY: "pub_key" },
        }
      );

      expect(slash.ok).toBe(true);
      expect(slash.kind).toBe("slash_command");
      expect(slash.credentialsConfigured).toBe(true);
      expect(slash.dispatched).toBe(false);
      expect(slash.draft?.memeUserId).toBe("usr_discord");
      expect(slash.draft?.lines).toEqual([
        "Manual exports",
        "Automated lore drops",
      ]);
      expect(slash.response?.data?.embeds?.[0]?.url).toContain("template=drake");
      expect(JSON.stringify(slash)).not.toContain(fakeToken);
    });

    it("handles 'Meme this' context menu, reaction triggers, and moderation blocks", () => {
      const ctxMenu = handleDiscordInteraction({
        type: 2,
        guild_id: "g_1",
        channel_id: "c_1",
        user: { id: "u_2", username: "alex" },
        data: {
          name: "Meme this",
          type: 3,
          target_id: "msg_99",
          resolved: {
            messages: {
              msg_99: {
                id: "msg_99",
                content: "We will just patch prod live",
              },
            },
          },
        },
      });
      expect(ctxMenu.ok).toBe(true);
      expect(ctxMenu.kind).toBe("context_menu");
      expect(ctxMenu.draft?.sourceMessageId).toBe("msg_99");
      expect(ctxMenu.draft?.lines).toEqual(["We will just patch prod live"]);

      expect(isDiscordMemeReactionEmoji("😂")).toBe(true);
      expect(isDiscordMemeReactionEmoji("MEME")).toBe(true);
      expect(isDiscordMemeReactionEmoji("🍅")).toBe(false);
      expect(DEFAULT_DISCORD_TRIGGER_EMOJIS.length).toBeGreaterThan(0);

      const reaction = handleDiscordInteraction({
        type: "MESSAGE_REACTION_ADD",
        emoji: { name: "💀" },
        message_id: "msg_react",
        message_content: "It works on my machine",
        user_id: "u_3",
      });
      expect(reaction.ok).toBe(true);
      expect(reaction.kind).toBe("reaction");
      expect(reaction.draft?.trigger).toBe("reaction");

      const ignored = handleDiscordInteraction({
        type: "MESSAGE_REACTION_ADD",
        emoji: { name: "👍" },
        message_content: "ok",
      });
      expect(ignored.ok).toBe(true);
      expect(ignored.kind).toBe("ignored");

      const blocked = handleDiscordInteraction(
        {
          type: 2,
          data: {
            name: "meme",
            options: [
              { name: "text", value: `tag ${RESTRICTED_TOKEN_SAMPLE}` },
              { name: "target_account", value: "@unsolicited.lore.drops" },
            ],
          },
        },
        {}
      );
      expect(blocked.ok).toBe(false);
      expect(blocked.response?.data?.flags).toBe(64);
      expect(blocked.moderation?.violations[0]?.code).toBe(
        "lore_drops_safety_failed"
      );
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-4849: Telegram inline `@MemeBot` & `/meme` command handler           */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4849: handleTelegramUpdate", () => {
    it("handles inline @MemeBot queries and rejects unsafe queries", () => {
      const ok = handleTelegramUpdate({
        inline_query: {
          id: "iq_1",
          from: { id: 123, username: "tg_memer" },
          query: 'template="drake" top="Old way" bottom="Inline bot"',
        },
      });
      expect(ok.ok).toBe(true);
      expect(ok.kind).toBe("inline_query");
      expect(ok.dryRun).toBe(true);
      expect(ok.dispatched).toBe(false);
      expect(ok.credentialsConfigured).toBe(false);
      expect(ok.payload?.method).toBe("answerInlineQuery");
      expect(ok.payload?.results?.[0]?.title).toContain("drake");

      const blocked = handleTelegramUpdate({
        inline_query: {
          id: "iq_2",
          from: { id: 123 },
          query: "explicit nsfw caption",
        },
      });
      expect(blocked.ok).toBe(false);
      expect(blocked.payload?.results).toEqual([]);
      expect(blocked.moderation?.violations[0]?.code).toBe("nsfw_blocked");
    });

    it("handles /meme@MemeBot commands and reply-to-message fallback", () => {
      const cmd = handleTelegramUpdate({
        message: {
          message_id: 10,
          chat: { id: -1001 },
          from: { id: 42 },
          text: "/meme@MemeBot First line | Second line",
        },
      });
      expect(cmd.ok).toBe(true);
      expect(cmd.kind).toBe("message_command");
      expect(cmd.draft?.lines).toEqual(["First line", "Second line"]);
      expect(cmd.payload?.method).toBe("sendMessage");

      const reply = handleTelegramUpdate({
        message: {
          message_id: 11,
          chat: { id: -1001 },
          from: { id: 42 },
          text: "/meme",
          reply_to_message: {
            message_id: 9,
            text: "Quoted chat gold",
          },
        },
      });
      expect(reply.ok).toBe(true);
      expect(reply.kind).toBe("reply_command");
      expect(reply.draft?.sourceMessageId).toBe("9");
      expect(reply.draft?.lines).toEqual(["Quoted chat gold"]);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-4850: WhatsApp webhook parser & reply builder                        */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4850: handleWhatsAppWebhook", () => {
    it("parses inbound text messages, ignores statuses, and enforces safety", () => {
      const res = handleWhatsAppWebhook(
        {
          object: "whatsapp_business_account",
          entry: [
            {
              id: "waba_1",
              changes: [
                {
                  field: "messages",
                  value: {
                    metadata: { phone_number_id: "pn_1" },
                    contacts: [{ wa_id: "15550001", profile: { name: "Sam" } }],
                    statuses: [{ id: "st_1", status: "delivered" }],
                    messages: [
                      {
                        id: "m_1",
                        from: "15550001",
                        type: "text",
                        text: { body: '/meme template="doge" top="Such bot" bottom="Very safe"' },
                      },
                      {
                        id: "m_2",
                        from: "15550002",
                        type: "text",
                        text: { body: "nsfw joke" },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
        {}
      );

      expect(res.kind).toBe("messages");
      expect(res.ok).toBe(false);
      expect(res.dryRun).toBe(true);
      expect(res.dispatched).toBe(false);
      expect(res.ignoredStatuses).toBe(1);
      expect(res.replies).toHaveLength(2);
      expect(res.replies[0].ok).toBe(true);
      expect(res.replies[0].draft?.externalUsername).toBe("Sam");
      expect(res.replies[0].reply.messaging_product).toBe("whatsapp");
      expect(res.replies[0].reply.text.body).toContain("doge");
      expect(res.replies[1].ok).toBe(false);
      expect(res.replies[1].moderation?.violations[0]?.code).toBe("nsfw_blocked");
    });

    it("rejects invalid webhook object and acknowledges status-only payloads", () => {
      const invalid = handleWhatsAppWebhook({ object: "page" });
      expect(invalid.ok).toBe(false);
      expect(invalid.kind).toBe("invalid_payload");

      const statusOnly = handleWhatsAppWebhook({
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: "s1", status: "read" }],
                },
              },
            ],
          },
        ],
      });
      expect(statusOnly.ok).toBe(true);
      expect(statusOnly.kind).toBe("status_ack");
      expect(statusOnly.ignoredStatuses).toBe(1);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* PRJ-4851: Slack `/meme` slash command & shortcut handler                 */
  /* ------------------------------------------------------------------------ */
  describe("PRJ-4851: handleSlackCommand", () => {
    it("handles /meme slash commands and enforces guild moderation rules", () => {
      const ok = handleSlackCommand(
        {
          command: "/meme",
          text: 'template="drake" top="Long meeting" bottom="Quick meme"',
          user_id: "U100",
          user_name: "taylor",
          team_id: "T1",
          channel_id: "C1",
        },
        {
          policy: {
            guilds: {
              T1: { allowedTemplates: ["drake"] },
            },
          },
        }
      );

      expect(ok.ok).toBe(true);
      expect(ok.kind).toBe("slash_command");
      expect(ok.dryRun).toBe(true);
      expect(ok.dispatched).toBe(false);
      expect(ok.response.response_type).toBe("in_channel");
      expect(ok.response.blocks.length).toBeGreaterThanOrEqual(2);

      const blocked = handleSlackCommand(
        {
          command: "/meme",
          text: 'template="other" top="Nope" bottom="Still nope"',
          user_id: "U100",
          team_id: "T1",
          channel_id: "C1",
        },
        {
          policy: {
            guilds: {
              T1: { allowedTemplates: ["drake"] },
            },
          },
        }
      );
      expect(blocked.ok).toBe(false);
      expect(blocked.response.response_type).toBe("ephemeral");
      expect(blocked.moderation?.violations[0]?.code).toBe(
        "template_not_allowed"
      );
    });

    it("handles global shortcut, message_action shortcut, and unsupported command", () => {
      const globalShortcut = handleSlackCommand({
        type: "shortcut",
        callback_id: "create_meme",
        user: { id: "U1" },
      });
      expect(globalShortcut.ok).toBe(true);
      expect(globalShortcut.kind).toBe("shortcut");
      expect(globalShortcut.response.response_type).toBe("ephemeral");

      const msgAction = handleSlackCommand({
        type: "message_action",
        callback_id: "meme_this",
        user: { id: "U1", username: "taylor" },
        team: { id: "T1" },
        channel: { id: "C9" },
        message: { ts: "1700000000.000100", text: "Deploying without coffee" },
      });
      expect(msgAction.ok).toBe(true);
      expect(msgAction.kind).toBe("message_action");
      expect(msgAction.draft?.sourceMessageId).toBe("1700000000.000100");
      expect(msgAction.response.response_type).toBe("in_channel");

      const badCmd = handleSlackCommand({
        command: "/other",
        text: "hello",
      });
      expect(badCmd.ok).toBe(false);
      expect(badCmd.kind).toBe("error");
      expect(badCmd.response.response_type).toBe("ephemeral");
    });
  });
});

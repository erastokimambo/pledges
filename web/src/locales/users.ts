// Strings for Super admin → Users (platform roles), in English and Swahili. i18n.ts merges them in.

export const en = {
  admin: {
    users: {
      title: 'Users',
      intro: 'Everyone with an account, newest first. Give staff a role so they can help without full access. Role changes need your 6-digit code and are written to the audit log.',
      searchFor: 'Users matching “{{q}}”',
      show: 'Show', all: 'All ({{n}})', staff: 'Staff ({{n}})',
      person: 'Person', joined: 'Joined', lastSeen: 'Last seen', events: 'Events', roles: 'Roles',
      loading: 'Loading users…', none: 'No one matches.',
      unverified: 'Not confirmed',
      no2fa: 'No authenticator',
      editRoles: 'Edit roles', rolesFor: 'Roles for {{name}}',
      saved: 'Roles saved for {{name}}.', noRole: 'No role',
      invite: '+ Invite user', inviteTitle: 'Invite user', sendInvite: 'Send invite',
      inviteIntro: 'They get one SMS with the sign-up link. When they sign up with this phone number, the roles you pick are theirs. If the number already has an account, the roles apply now.',
      name: 'Name', phone: 'Phone number', phoneNeeded: 'Enter a phone number.', roleNeeded: 'Pick at least one role.',
      inviteSaved: 'Invite sent to {{name}}.', grantedNow: '{{name}} already has an account: roles given now and SMS sent.',
      smsFailed: 'The SMS did not go out ({{why}}). Send them the sign-up link yourself.',
      invited: 'Invited, not signed up yet ({{n}})', invitedHint: 'Their roles start once they sign up with this phone number.',
      invitedOn: 'invited {{date}}', pending: 'Waiting', cancelInvite: 'Cancel invite', cancelTitle: 'Cancel the invite for {{name}}?',
      cancelBody: 'The link in their SMS will still open the site, but signing up will no longer give them a role.',
      inviteCancelled: 'Invite for {{name}} cancelled.',
      role: { owner: 'Owner', super_admin: 'Super admin', support: 'Support', finance: 'Finance' },
      can: {
        super_admin: 'Everything, including prices, keys and roles.',
        support: 'Reads all events, users, vendors and errors. Cannot change them.',
        finance: 'Sees events and payments, confirms or rejects payments.',
      },
    },
  },
};

export const sw: typeof en = {
  admin: {
    users: {
      title: 'Watumiaji',
      intro: 'Kila mwenye akaunti, wapya kwanza. Mpe mfanyakazi nafasi ili asaidie bila ruhusa zote. Kubadilisha nafasi kunahitaji namba yako ya tarakimu 6 na kunaandikwa kwenye kumbukumbu.',
      searchFor: 'Watumiaji wanaolingana na “{{q}}”',
      show: 'Onyesha', all: 'Wote ({{n}})', staff: 'Wafanyakazi ({{n}})',
      person: 'Mtu', joined: 'Alijiunga', lastSeen: 'Alionekana', events: 'Shughuli', roles: 'Nafasi',
      loading: 'Inapakia watumiaji…', none: 'Hakuna anayelingana.',
      unverified: 'Hajathibitishwa',
      no2fa: 'Hana authenticator',
      editRoles: 'Badilisha nafasi', rolesFor: 'Nafasi za {{name}}',
      saved: 'Nafasi za {{name}} zimehifadhiwa.', noRole: 'Hana nafasi',
      invite: '+ Alika mtumiaji', inviteTitle: 'Alika mtumiaji', sendInvite: 'Tuma mwaliko',
      inviteIntro: 'Atapata SMS moja yenye kiungo cha kujisajili. Akijisajili kwa namba hii, nafasi utakazochagua zitakuwa zake. Kama namba tayari ina akaunti, nafasi zinaanza sasa hivi.',
      name: 'Jina', phone: 'Namba ya simu', phoneNeeded: 'Weka namba ya simu.', roleNeeded: 'Chagua angalau nafasi moja.',
      inviteSaved: 'Mwaliko umetumwa kwa {{name}}.', grantedNow: '{{name}} tayari ana akaunti: amepewa nafasi sasa na SMS imetumwa.',
      smsFailed: 'SMS haikutoka ({{why}}). Mtumie kiungo cha kujisajili wewe mwenyewe.',
      invited: 'Walioalikwa, bado hawajajisajili ({{n}})', invitedHint: 'Nafasi zao zinaanza wakijisajili kwa namba hii.',
      invitedOn: 'alialikwa {{date}}', pending: 'Anasubiriwa', cancelInvite: 'Futa mwaliko', cancelTitle: 'Futa mwaliko wa {{name}}?',
      cancelBody: 'Kiungo kwenye SMS yake bado kitafungua tovuti, lakini kujisajili hakutampa nafasi tena.',
      inviteCancelled: 'Mwaliko wa {{name}} umefutwa.',
      role: { owner: 'Mmiliki', super_admin: 'Msimamizi mkuu', support: 'Huduma kwa wateja', finance: 'Fedha' },
      can: {
        super_admin: 'Kila kitu, pamoja na bei, funguo na nafasi.',
        support: 'Anaona shughuli zote, watumiaji, watoa huduma na hitilafu. Hawezi kubadilisha.',
        finance: 'Anaona shughuli na malipo, anathibitisha au kukataa malipo.',
      },
    },
  },
};

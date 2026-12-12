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
      role: { owner: 'Mmiliki', super_admin: 'Msimamizi mkuu', support: 'Huduma kwa wateja', finance: 'Fedha' },
      can: {
        super_admin: 'Kila kitu, pamoja na bei, funguo na nafasi.',
        support: 'Anaona shughuli zote, watumiaji, watoa huduma na hitilafu. Hawezi kubadilisha.',
        finance: 'Anaona shughuli na malipo, anathibitisha au kukataa malipo.',
      },
    },
  },
};

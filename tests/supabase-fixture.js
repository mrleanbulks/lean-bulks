const rows = new Map();
const photos = new Map();
const people = {
  'amy@example.invalid': 'eb5f935a-6c32-44dc-bf8c-29c7155489ec',
  'ben@example.invalid': 'aec04bf6-4dcf-4d0b-a345-176823cfcaa5'
};

window.supabase = {
  createClient() {
    let current = null;
    const listeners = [];
    const copy = value => structuredClone(value);
    return {
      auth: {
        onAuthStateChange(fn) {
          listeners.push(fn);
          setTimeout(() => fn('INITIAL_SESSION', null), 0);
        },
        async signInWithPassword({email}) {
          current = {id: people[email], email};
          return {data: {session: {user: current}}};
        },
        async signOut() {
          current = null;
          for (const fn of listeners) fn('SIGNED_OUT', null);
          return {};
        }
      },
      from(table) {
        const where = {};
        let insert, update;
        const query = {
          eq(key, value) { where[key] = value; return this; },
          select() { return this; },
          insert(row) { insert = row; return this; },
          update(fields) { update = fields; return this; },
          async single() { return this.maybeSingle(); },
          async maybeSingle() {
            if (table !== 'training_logs') throw Error('Unexpected table ' + table);
            const id = current.id;
            if (insert?.user_id === id) rows.set(id, copy(insert));
            if (where.user_id && where.user_id !== id) return {data: null};
            const row = rows.get(id);
            if (update && row?.revision === where.revision) Object.assign(row, copy(update));
            return {data: row ? copy(row) : null};
          }
        };
        return query;
      },
      storage: {
        from(bucket) {
          if (bucket !== 'lean-bulks-progress') throw Error('Unexpected bucket ' + bucket);
          const own = path => path.startsWith(current.id + '/');
          return {
            async upload(path, blob) {
              if (!own(path)) throw Error('Foreign folder in frontend test');
              photos.set(path, blob);
              return {};
            },
            async download(path) { return {data: own(path) && photos.get(path)}; },
            async remove(paths) {
              for (const path of paths.filter(own)) photos.delete(path);
              return {};
            }
          };
        }
      }
    };
  }
};

"""Idempotent: safe to run any number of times. Run from the backend folder: python seed.py"""
import json
from pathlib import Path
from app.db import connect

DATA = Path(__file__).parent / "data"
R = json.loads((DATA / "restaurants.seed.json").read_text(encoding="utf-8"))
D = json.loads((DATA / "dishes.seed.json").read_text(encoding="utf-8"))

def upsert(db, table, rows):
    cols = list(rows[0])
    sets = ", ".join(f"{c} = excluded.{c}" for c in cols if c != "id")
    sql = (f"insert into {table} ({', '.join(cols)}) values ({', '.join(f'%({c})s' for c in cols)}) "
           f"on conflict (id) do update set {sets}")
    db.cursor().executemany(sql, rows)

def main():
    with connect() as db:
        db.execute((DATA / "schema.sql").read_text())
        upsert(db, "restaurants", R)
        upsert(db, "dishes", D)
        n = db.execute("select (select count(*) from restaurants) r, (select count(*) from dishes) d").fetchone()
        flagged = [x["id"] for x in db.execute("select id from restaurants where flagged order by id")]
        assert (n["r"], n["d"], len(flagged)) == (120, 3000, 8), (n, flagged)
        print(f"\nTwiggy seed complete\n  Restaurants : {n['r']}\n  Dishes      : {n['d']}\n  Flagged     : {', '.join(flagged)}")
        print("\nDishes at active restaurants")
        rows = db.execute(r"""select r.city, count(*) filter (where d.name ~* 'chicken biryani') chicken_biryani,
            count(*) filter (where d.name ~* 'paneer biryani') paneer_biryani,
            count(*) filter (where d.name ~* 'jamun|rasmalai|custard|brownie|chikki') dessert,
            count(*) filter (where r.cuisine = 'Chinese') chinese, count(*) filter (where d.jain_friendly) jain
            from dishes d join restaurants r on r.id = d.restaurant_id where r.is_open group by r.city order by r.city""").fetchall()
        head = ["City", "Chicken biryani", "Paneer biryani", "Dessert", "Chinese", "Jain"]
        line = lambda cells: "  " + f"{cells[0]:<11}" + "".join(f"{c:>17}" for c in cells[1:])
        print(line(head))
        print("  " + "-" * (len(line(head)) - 2))
        for row in rows:
            print(line([str(v) for v in row.values()]))

if __name__ == "__main__":
    main()

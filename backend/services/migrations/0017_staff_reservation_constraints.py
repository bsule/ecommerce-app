from django.db import migrations


def change_constraints(apps, schema_editor, reverse=False):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute(
        "ALTER TABLE services_booking DROP CONSTRAINT services_no_overlapping_confirmed"
    )
    if reverse:
        schema_editor.execute(
            "ALTER TABLE services_booking DROP CONSTRAINT services_no_overlapping_staff"
        )
    where = (
        "status = 'confirmed'" if reverse else "status = 'confirmed' AND staff_calendar_id IS NULL"
    )
    schema_editor.execute(
        "ALTER TABLE services_booking ADD CONSTRAINT services_no_overlapping_confirmed "
        "EXCLUDE USING gist (provider_id WITH =, tstzrange(occupied_start, occupied_end, '[)') WITH &&) "
        f"WHERE ({where})"
    )
    if not reverse:
        schema_editor.execute(
            "ALTER TABLE services_booking ADD CONSTRAINT services_no_overlapping_staff "
            "EXCLUDE USING gist (staff_calendar_id WITH =, tstzrange(occupied_start, occupied_end, '[)') WITH &&) "
            "WHERE (status = 'confirmed' AND staff_calendar_id IS NOT NULL)"
        )


def restore_constraints(apps, schema_editor):
    change_constraints(apps, schema_editor, reverse=True)


class Migration(migrations.Migration):
    dependencies = [("services", "0016_staffcalendar_booking_staff_calendar")]
    operations = [migrations.RunPython(change_constraints, restore_constraints)]

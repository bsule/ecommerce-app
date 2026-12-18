from django.db import migrations


def add_constraint(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
        schema_editor.execute(
            "ALTER TABLE services_booking ADD CONSTRAINT services_no_overlapping_confirmed "
            "EXCLUDE USING gist (provider_id WITH =, "
            "tstzrange(occupied_start, occupied_end, '[)') WITH &&) WHERE (status = 'confirmed')"
        )


def remove_constraint(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute(
            "ALTER TABLE services_booking DROP CONSTRAINT services_no_overlapping_confirmed"
        )


class Migration(migrations.Migration):
    dependencies = [("services", "0002_listing_buffer_after_listing_buffer_before_and_more")]
    operations = [migrations.RunPython(add_constraint, remove_constraint)]

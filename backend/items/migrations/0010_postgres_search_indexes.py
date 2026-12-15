from django.contrib.postgres.indexes import GinIndex, OpClass
from django.contrib.postgres.search import SearchVector
from django.db import migrations


def indexes():
    config = "english"
    return [
        GinIndex(
            SearchVector("name", config=config, weight="A")
            + SearchVector("short_description", config=config, weight="B")
            + SearchVector("description", config=config, weight="C"),
            name="items_product_search_gin",
        ),
        GinIndex(OpClass("name", name="gin_trgm_ops"), name="items_name_trigram_gin"),
    ]


def create_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    model = apps.get_model("items", "items")
    for index in indexes():
        schema_editor.add_index(model, index)


def remove_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    model = apps.get_model("items", "items")
    for index in indexes():
        schema_editor.remove_index(model, index)


class Migration(migrations.Migration):
    dependencies = [("items", "0009_brand_itemimage_alter_category_options_and_more")]
    operations = [migrations.RunPython(create_indexes, remove_indexes)]

from django.contrib.auth import password_validation
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer


def check_password_strength(password, user, field):
    try:
        password_validation.validate_password(password, user)
    except ValidationError as exc:
        raise serializers.ValidationError({field: exc.messages}) from exc


class UserSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(max_length=254)

    class Meta:
        model = User
        fields = ("id", "username", "email", "first_name", "last_name", "date_joined", "is_staff")
        read_only_fields = ("id", "username", "date_joined", "is_staff")

    def validate_email(self, value):
        users = User.objects.filter(email__iexact=value)
        if self.instance is not None:
            users = users.exclude(pk=self.instance.pk)
        if users.exists():
            raise serializers.ValidationError("This email is already registered.")
        return value


class RegisterSerializer(UserSerializer):
    username = serializers.CharField(
        max_length=150, validators=User._meta.get_field("username").validators
    )
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password2 = serializers.CharField(write_only=True, trim_whitespace=False)

    class Meta(UserSerializer.Meta):
        fields = (*UserSerializer.Meta.fields, "password", "password2")
        read_only_fields = ("id", "date_joined", "is_staff")

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("This username is already taken.")
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password2"]:
            raise serializers.ValidationError({"password2": "Passwords do not match."})
        candidate = User(
            **{key: value for key, value in attrs.items() if key not in {"password", "password2"}}
        )
        check_password_strength(attrs["password"], candidate, "password")
        return attrs

    def create(self, validated_data):
        validated_data.pop("password2")
        return User.objects.create_user(**validated_data)


class LoginSerializer(TokenObtainPairSerializer):
    default_error_messages = {"no_active_account": "Invalid username or password."}

    def validate(self, attrs):
        username = attrs["username"]
        try:
            attrs["username"] = User.objects.get(username__iexact=username).username
        except User.DoesNotExist:
            pass  # Django still runs its password hasher for unknown usernames.
        except User.MultipleObjectsReturned:
            # Legacy accounts can differ only by case.
            attrs["username"] = username
        tokens = super().validate(attrs)
        return {**tokens, "user": UserSerializer(self.user).data}


class UserResponseSerializer(serializers.Serializer):
    user = UserSerializer()


class LoginResponseSerializer(UserResponseSerializer):
    access = serializers.CharField()
    refresh = serializers.CharField()


class RefreshInputSerializer(serializers.Serializer):
    refresh = serializers.CharField(trim_whitespace=False)


class AccessResponseSerializer(serializers.Serializer):
    access = serializers.CharField()


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        user = self.context["request"].user
        if not user.check_password(attrs["current_password"]):
            raise serializers.ValidationError({"current_password": "Incorrect password."})
        check_password_strength(attrs["new_password"], user, "new_password")
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(max_length=64)
    token = serializers.CharField(max_length=128)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)

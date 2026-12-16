from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .booking_views import Conflict, provider_for
from .models import ProviderMembership


class TeamMember(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    id = serializers.IntegerField(read_only=True)

    class Meta:
        model = ProviderMembership
        fields = ("id", "username", "role")


class TeamChange(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    role = serializers.ChoiceField(choices=("manager", "scheduler"))


class TeamView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=TeamMember(many=True))
    def get(self, request, slug):
        provider = provider_for(request.user, slug, roles=("owner",))
        return Response(
            TeamMember(provider.memberships.select_related("user").order_by("pk"), many=True).data
        )

    @extend_schema(request=TeamChange, responses=TeamMember)
    @transaction.atomic
    def put(self, request, slug):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        form = TeamChange(data=request.data)
        form.is_valid(raise_exception=True)
        user = get_object_or_404(
            get_user_model(), username=form.validated_data["username"], is_active=True
        )
        if provider.memberships.filter(user=user, role=ProviderMembership.Role.OWNER).exists():
            raise Conflict("The owner role cannot be changed here.")
        member, _ = provider.memberships.update_or_create(
            user=user,
            defaults={"role": form.validated_data["role"]},
        )
        return Response(TeamMember(member).data)


class RemoveTeamMemberView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={204: None})
    @transaction.atomic
    def delete(self, request, slug, pk):
        provider = provider_for(request.user, slug, lock=True, roles=("owner",))
        member = get_object_or_404(
            provider.memberships.exclude(role=ProviderMembership.Role.OWNER), pk=pk
        )
        member.delete()
        return Response(status=204)

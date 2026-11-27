<?php

it('keeps the messaging egress IP allocated and assigns it through fck-nat on replacement', function () {
    $network = file_get_contents(base_path('../infra/terraform/network.tf'));

    expect($network)
        ->toContain('prevent_destroy = true')
        ->toContain('echo "eip_id=${aws_eip.nat.id}" >> /etc/fck-nat.conf')
        ->toContain('echo "eni_id=${aws_network_interface.nat.id}" > /etc/fck-nat.conf')
        ->toContain('from = aws_eip_association.nat')
        ->toContain('destroy = false')
        ->not->toContain('resource "aws_eip_association" "nat"');
});

it('grants NAT replacement instances only the reserved address and tagged outbound interfaces', function () {
    $network = file_get_contents(base_path('../infra/terraform/network.tf'));

    expect($network)
        ->toContain('actions   = ["ec2:AssociateAddress"]')
        ->toContain('resources = [aws_eip.nat.arn]')
        ->toContain('variable = "ec2:ResourceTag/Name"')
        ->toContain('values   = ["${local.name}-nat-outbound"]')
        ->toContain('resource_type = "network-interface"')
        ->toContain('Name    = "${local.name}-nat-outbound"')
        ->toContain('depends_on = [aws_iam_role_policy.nat]')
        ->not->toContain('ec2:ReleaseAddress');
});
